import { useCallback, useEffect, useRef, useState } from "react";
import {
  createSpeechRecognition,
  encodePcmChunksToWav,
  isMediaRecorderSupported,
  isSpeechRecognitionSupported,
  isTauriWebView,
  registerWakeWordController,
  transcribeAudioBlob,
} from "../services/voiceService.js";

const PREFERENCE_KEY = "flexiaura-wake-phrase-enabled";
const WAKE_PATTERN = /\b(?:hey|hi)[\s,!.?;:-]+(?:aura|aurora|ora|laura)\b[\s,!.?;:-]*/i;
const MIN_WAKE_DURATION_SEC = 0.35;
const MAX_WAKE_DURATION_SEC = 4.5;
const WAKE_SILENCE_STOP_MS = 650;
const WAKE_COOLDOWN_MS = 1200;

let microphonePermissionRequest;

function requestMicrophonePermission() {
  if (!navigator.mediaDevices?.getUserMedia) return Promise.resolve();
  if (!microphonePermissionRequest) {
    microphonePermissionRequest = navigator.mediaDevices.getUserMedia({ audio: true })
      .then((stream) => {
        stream.getTracks().forEach((track) => track.stop());
      })
      .catch((error) => {
        microphonePermissionRequest = null;
        throw error;
      });
  }
  return microphonePermissionRequest;
}

function readPreference() {
  try {
    return localStorage.getItem(PREFERENCE_KEY) === "true";
  } catch {
    return false;
  }
}

function savePreference(enabled) {
  try {
    localStorage.setItem(PREFERENCE_KEY, String(enabled));
  } catch {
    // The current session can still use wake detection if storage is unavailable.
  }
}

export function useWakeWord({ onWake, lang = "en-US", active = true, autoStart = false } = {}) {
  const useVadBackendMode =
    isMediaRecorderSupported() &&
    (isTauriWebView() || !isSpeechRecognitionSupported());
  const isSupported = useVadBackendMode || isSpeechRecognitionSupported();

  const [isEnabled, setIsEnabled] = useState(readPreference);
  const [isListening, setIsListening] = useState(false);
  const [error, setError] = useState("");

  const recognitionRef = useRef(null);
  const enabledRef = useRef(false);
  const pausedRef = useRef(false);
  const isListeningRef = useRef(false);
  const wakeResultRef = useRef(null);
  const onWakeRef = useRef(onWake);
  const restartTimerRef = useRef(null);
  const pauseCallbacksRef = useRef([]);
  const retryDelayRef = useRef(700);
  const fatalErrorRef = useRef(false);

  // VAD backend-mode refs (zero WebView2 SpeechRecognition dependency)
  const vadStreamRef = useRef(null);
  const vadContextRef = useRef(null);
  const vadProcessorRef = useRef(null);
  const vadGainRef = useRef(null);
  const vadInFlightRef = useRef(false);
  const vadCooldownUntilRef = useRef(0);
  const vadAbortRef = useRef(null);
  const vadMountedRef = useRef(true);

  useEffect(() => {
    onWakeRef.current = onWake;
  }, [onWake]);

  const flushPauseCallbacks = useCallback(() => {
    const callbacks = pauseCallbacksRef.current;
    pauseCallbacksRef.current = [];
    callbacks.forEach((callback) => {
      try {
        callback();
      } catch {
        // Ignore listener callback errors during teardown.
      }
    });
  }, []);

  const clearRestartTimer = useCallback(() => {
    if (restartTimerRef.current) {
      window.clearTimeout(restartTimerRef.current);
      restartTimerRef.current = null;
    }
  }, []);

  const stopVadListener = useCallback(() => {
    vadAbortRef.current?.abort();
    vadAbortRef.current = null;

    if (vadProcessorRef.current) {
      try {
        vadProcessorRef.current.onaudioprocess = null;
        vadProcessorRef.current.disconnect();
      } catch {
        // Ignore disconnect errors.
      }
      vadProcessorRef.current = null;
    }
    if (vadGainRef.current) {
      try {
        vadGainRef.current.disconnect();
      } catch {
        // Ignore disconnect errors.
      }
      vadGainRef.current = null;
    }
    if (vadContextRef.current) {
      vadContextRef.current.close().catch(() => {});
      vadContextRef.current = null;
    }
    if (vadStreamRef.current) {
      vadStreamRef.current.getTracks().forEach((track) => track.stop());
      vadStreamRef.current = null;
    }

    isListeningRef.current = false;
    if (vadMountedRef.current) {
      setIsListening(false);
    }
    flushPauseCallbacks();
  }, [flushPauseCallbacks]);

  const startVadListener = useCallback(async () => {
    if (!enabledRef.current || pausedRef.current || fatalErrorRef.current) return;
    if (vadStreamRef.current) return;

    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (permissionError) {
      console.warn("Wake word microphone error:", permissionError);
      fatalErrorRef.current = true;
      enabledRef.current = false;
      savePreference(false);
      if (vadMountedRef.current) {
        setIsEnabled(false);
        setIsListening(false);
        setError(
          permissionError?.name === "NotAllowedError" || permissionError?.name === "PermissionDeniedError"
            ? "Microphone access is blocked. Allow microphone access for FlexiAura, then restart the app."
            : "Could not access the microphone for Hey Aura.",
        );
      }
      return;
    }

    if (!enabledRef.current || pausedRef.current || !vadMountedRef.current) {
      stream.getTracks().forEach((track) => track.stop());
      return;
    }

    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) {
      stream.getTracks().forEach((track) => track.stop());
      setError("Audio capture is not supported in this runtime.");
      return;
    }

    const audioContext = new AudioCtx();
    const sampleRate = audioContext.sampleRate;
    const source = audioContext.createMediaStreamSource(stream);
    const processor = audioContext.createScriptProcessor(4096, 1, 1);
    const silentGain = audioContext.createGain();
    silentGain.gain.value = 0;

    vadStreamRef.current = stream;
    vadContextRef.current = audioContext;
    vadProcessorRef.current = processor;
    vadGainRef.current = silentGain;

    // Keep ~0.5s of pre-roll audio so "Hey" isn't clipped when energy rises.
    const preRollMaxChunks = Math.max(2, Math.ceil((sampleRate * 0.5) / 4096));
    const preRollChunks = [];
    let captureChunks = [];
    let isCapturing = false;
    let lastSpeechAt = 0;
    let captureStartedAt = 0;
    let noiseFloor = 0.008;

    const submitWakeClip = async (chunks) => {
      if (vadInFlightRef.current || pausedRef.current || !enabledRef.current) return;
      const wavBlob = encodePcmChunksToWav(chunks, sampleRate, 16000);
      if (!wavBlob) return;

      vadInFlightRef.current = true;
      const controller = new AbortController();
      vadAbortRef.current = controller;

      try {
        const transcript = await transcribeAudioBlob(wavBlob, {
          mode: "wake",
          signal: controller.signal,
        });
        if (!vadMountedRef.current || pausedRef.current || !enabledRef.current) return;

        if (transcript) {
          const match = WAKE_PATTERN.exec(transcript);
          if (match) {
            const command = transcript.slice(match.index + match[0].length).trim();
            pausedRef.current = true;
            stopVadListener();
            onWakeRef.current?.(command);
            return;
          }
        }
        setError("");
      } catch (transcribeError) {
        if (transcribeError.name === "AbortError") return;
        console.warn("Wake clip transcription error:", transcribeError);
        if (vadMountedRef.current) {
          setError(transcribeError.message || "Wake listening could not reach the backend.");
        }
      } finally {
        if (vadAbortRef.current === controller) {
          vadAbortRef.current = null;
        }
        vadInFlightRef.current = false;
        vadCooldownUntilRef.current = Date.now() + WAKE_COOLDOWN_MS;
      }
    };

    processor.onaudioprocess = (event) => {
      if (!enabledRef.current || pausedRef.current) return;

      const input = event.inputBuffer.getChannelData(0);
      let sumSquares = 0;
      for (let i = 0; i < input.length; i += 1) {
        sumSquares += input[i] * input[i];
      }
      const rms = Math.sqrt(sumSquares / input.length);
      const now = Date.now();
      const threshold = Math.max(0.022, noiseFloor * 3.2);

      // Slowly adapt ambient noise floor when not speaking.
      if (!isCapturing && rms < threshold) {
        noiseFloor = noiseFloor * 0.95 + rms * 0.05;
      }

      const chunkCopy = new Float32Array(input);

      if (!isCapturing) {
        preRollChunks.push(chunkCopy);
        if (preRollChunks.length > preRollMaxChunks) {
          preRollChunks.shift();
        }

        if (rms >= threshold && !vadInFlightRef.current && now >= vadCooldownUntilRef.current) {
          isCapturing = true;
          captureChunks = [...preRollChunks];
          preRollChunks.length = 0;
          captureStartedAt = now;
          lastSpeechAt = now;
        }
        return;
      }

      captureChunks.push(chunkCopy);
      if (rms >= threshold * 0.85) {
        lastSpeechAt = now;
      }

      const captureDurationSec = (now - captureStartedAt) / 1000;
      const silenceMs = now - lastSpeechAt;

      if (silenceMs >= WAKE_SILENCE_STOP_MS || captureDurationSec >= MAX_WAKE_DURATION_SEC) {
        const finishedChunks = captureChunks;
        captureChunks = [];
        isCapturing = false;
        if (captureDurationSec >= MIN_WAKE_DURATION_SEC) {
          void submitWakeClip(finishedChunks);
        }
      }
    };

    source.connect(processor);
    processor.connect(silentGain);
    silentGain.connect(audioContext.destination);

    isListeningRef.current = true;
    setError("");
    setIsListening(true);
  }, [stopVadListener]);

  const startRecognition = useCallback(() => {
    clearRestartTimer();
    if (!enabledRef.current || pausedRef.current || fatalErrorRef.current) {
      return;
    }

    if (useVadBackendMode) {
      void startVadListener();
      return;
    }

    if (!recognitionRef.current) return;
    try {
      recognitionRef.current.start();
    } catch (startError) {
      if (startError.name !== "InvalidStateError") {
        console.warn("Wake word start failed:", startError);
        setError("Could not start wake listening. Check microphone access and try again.");
      }
    }
  }, [clearRestartTimer, startVadListener, useVadBackendMode]);

  const enable = useCallback(() => {
    if (!active) return false;
    if (!isSupported) {
      setError("Wake listening is not supported by this desktop runtime.");
      return false;
    }

    fatalErrorRef.current = false;
    retryDelayRef.current = 700;

    if (useVadBackendMode) {
      enabledRef.current = true;
      pausedRef.current = false;
      setIsEnabled(true);
      setError("");
      savePreference(true);
      void startVadListener();
      return true;
    }

    let recognition = recognitionRef.current;
    if (!recognition) {
      recognition = createSpeechRecognition({ lang, continuous: true, interimResults: true });
      if (!recognition) {
        setError("Wake listening is not supported by this desktop runtime.");
        return false;
      }

      recognition.onstart = () => {
        retryDelayRef.current = 700;
        isListeningRef.current = true;
        setError("");
        setIsListening(true);
      };

      recognition.onresult = (event) => {
        const startIndex = Math.max(0, (event.resultIndex || 0) - 2);
        const transcript = Array.from(event.results)
          .slice(startIndex)
          .map((result) => result[0]?.transcript || "")
          .join(" ")
          .replace(/\s+/g, " ")
          .trim();
        const match = WAKE_PATTERN.exec(transcript);

        if (!match || wakeResultRef.current !== null) return;

        const command = transcript.slice(match.index + match[0].length).trim();
        wakeResultRef.current = command;
        pausedRef.current = true;
        clearRestartTimer();
        try {
          recognition.stop();
        } catch {
          // Will resume or deliver wake event in onend if active.
        }
      };

      recognition.onerror = (event) => {
        if (event.error === "aborted" || event.error === "no-speech") return;

        console.warn("Wake word speech recognition error:", event.error);

        if (event.error === "not-allowed" || event.error === "service-not-allowed") {
          enabledRef.current = false;
          fatalErrorRef.current = true;
          setIsEnabled(false);
          savePreference(false);
          setError(
            event.error === "service-not-allowed"
              ? "Speech recognition service is blocked in this desktop runtime."
              : "Microphone access was denied. Allow microphone access to enable Hey Aura.",
          );
          return;
        }

        if (event.error === "audio-capture") {
          fatalErrorRef.current = true;
          setError("No microphone was found. Check your microphone and click Retry.");
          return;
        }

        if (event.error === "network") {
          retryDelayRef.current = Math.min(retryDelayRef.current * 2, 8000);
          setError("Wake listening needs a network connection. Retrying automatically.");
          return;
        }

        retryDelayRef.current = Math.min(retryDelayRef.current * 2, 6000);
        setError(`Wake listening stopped (${event.error}). Retrying automatically.`);
      };

      recognition.onend = () => {
        isListeningRef.current = false;
        setIsListening(false);
        flushPauseCallbacks();

        if (wakeResultRef.current !== null) {
          const command = wakeResultRef.current;
          wakeResultRef.current = null;
          onWakeRef.current?.(command);
          return;
        }

        if (enabledRef.current && !pausedRef.current && !fatalErrorRef.current) {
          clearRestartTimer();
          restartTimerRef.current = window.setTimeout(startRecognition, retryDelayRef.current);
        }
      };

      recognitionRef.current = recognition;
    }

    enabledRef.current = true;
    pausedRef.current = false;
    setIsEnabled(true);
    setError("");
    savePreference(true);
    startRecognition();
    return true;
  }, [
    active,
    clearRestartTimer,
    flushPauseCallbacks,
    isSupported,
    lang,
    startRecognition,
    startVadListener,
    useVadBackendMode,
  ]);

  const disable = useCallback(() => {
    enabledRef.current = false;
    pausedRef.current = true;
    fatalErrorRef.current = false;
    wakeResultRef.current = null;
    setIsEnabled(false);
    setIsListening(false);
    savePreference(false);
    clearRestartTimer();
    if (useVadBackendMode) {
      stopVadListener();
      return;
    }
    try {
      recognitionRef.current?.stop();
    } catch {
      flushPauseCallbacks();
    }
  }, [clearRestartTimer, flushPauseCallbacks, stopVadListener, useVadBackendMode]);

  const pause = useCallback((onStopped) => {
    pausedRef.current = true;
    clearRestartTimer();

    if (useVadBackendMode) {
      if (onStopped) pauseCallbacksRef.current.push(onStopped);
      stopVadListener();
      return;
    }

    if (!isListeningRef.current) {
      onStopped?.();
      return;
    }

    if (onStopped) {
      pauseCallbacksRef.current.push(onStopped);
    }

    try {
      recognitionRef.current?.stop();
    } catch {
      isListeningRef.current = false;
      flushPauseCallbacks();
    }
  }, [clearRestartTimer, flushPauseCallbacks, stopVadListener, useVadBackendMode]);

  const resume = useCallback(() => {
    if (!enabledRef.current || fatalErrorRef.current) return;
    pausedRef.current = false;
    clearRestartTimer();
    restartTimerRef.current = window.setTimeout(startRecognition, 500);
  }, [clearRestartTimer, startRecognition]);

  useEffect(() => {
    if (!active) return undefined;
    return registerWakeWordController({
      isListening: () => isListeningRef.current || (enabledRef.current && !pausedRef.current),
      pause,
      resume,
    });
  }, [active, pause, resume]);

  useEffect(() => {
    vadMountedRef.current = true;
    let cancelled = false;
    const shouldStart = active && (autoStart || readPreference());

    if (shouldStart && !isSupported) {
      setError("Wake listening is not supported by this desktop runtime.");
    } else if (shouldStart) {
      requestMicrophonePermission()
        .then(() => {
          if (!cancelled) enable();
        })
        .catch((permissionError) => {
          if (cancelled) return;
          enabledRef.current = false;
          setIsEnabled(false);
          savePreference(false);
          setError(permissionError.name === "NotAllowedError" || permissionError.name === "PermissionDeniedError"
            ? "Microphone access is blocked. Allow microphone access for FlexiAura, then restart the app."
            : "Could not access the microphone. Check that it is connected and available.");
        });
    }

    return () => {
      cancelled = true;
      vadMountedRef.current = false;
      enabledRef.current = false;
      pausedRef.current = true;
      isListeningRef.current = false;
      clearRestartTimer();
      stopVadListener();
      recognitionRef.current?.abort?.();
      recognitionRef.current = null;
    };
  }, [active, autoStart, clearRestartTimer, enable, isSupported, stopVadListener]);

  return {
    isSupported,
    isEnabled: active && isEnabled,
    isListening,
    error,
    enable,
    disable,
    pause,
    resume,
  };
}
