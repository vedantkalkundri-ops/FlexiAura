import { useCallback, useEffect, useRef, useState } from "react";
import {
  createSpeechRecognition,
  isMediaRecorderSupported,
  isSpeechRecognitionSupported,
  isTauriWebView,
  pickSupportedAudioMimeType,
  releaseMicrophoneAfterSpeech,
  requestMicrophoneForSpeech,
  transcribeAudioBlob,
} from "../services/voiceService";

const SILENCE_THRESHOLD = 0.022;
const SILENCE_STOP_MS = 1400;
const NO_SPEECH_TIMEOUT_MS = 7000;
const MAX_RECORDING_MS = 20000;

function getErrorMessage(errorCode) {
  switch (errorCode) {
    case "not-allowed":
    case "service-not-allowed":
      return "Microphone access or speech service was blocked. Check microphone permissions for FlexiAura.";
    case "no-speech":
      return "No speech was detected. Please try again.";
    case "audio-capture":
      return "No microphone was found. Check your microphone and try again.";
    case "network":
      return "Speech recognition needs a network connection.";
    case "language-not-supported":
      return "The selected language is not supported for speech recognition.";
    default:
      return `Speech recognition stopped unexpectedly (${errorCode || "unknown"}). Please try again.`;
  }
}

export function useSpeechRecognition({
  lang = "en-US",
  continuous = false,
  interimResults = true,
} = {}) {
  const useRecorderMode =
    isMediaRecorderSupported() &&
    (isTauriWebView() || !isSpeechRecognitionSupported());
  const isSupported = useRecorderMode || isSpeechRecognitionSupported();

  const [isListening, setIsListening] = useState(false);
  const [transcript, setTranscript] = useState("");
  const [interimTranscript, setInterimTranscript] = useState("");
  const [error, setError] = useState(null);

  const recognitionRef = useRef(null);
  const finalTranscriptRef = useRef("");
  const pausedWakeWordRef = useRef(false);

  // Recorder-mode refs (used in Tauri WebView2 and runtimes without Web Speech STT)
  const recorderRef = useRef(null);
  const streamRef = useRef(null);
  const chunksRef = useRef([]);
  const audioContextRef = useRef(null);
  const vadTimerRef = useRef(null);
  const maxTimerRef = useRef(null);
  const abortControllerRef = useRef(null);
  const recorderActiveRef = useRef(false);
  const cancelledRef = useRef(false);
  const mountedRef = useRef(true);

  const cleanupRecorderResources = useCallback(() => {
    if (vadTimerRef.current) {
      window.clearInterval(vadTimerRef.current);
      vadTimerRef.current = null;
    }
    if (maxTimerRef.current) {
      window.clearTimeout(maxTimerRef.current);
      maxTimerRef.current = null;
    }
    if (audioContextRef.current) {
      audioContextRef.current.close().catch(() => {});
      audioContextRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    recorderRef.current = null;
    recorderActiveRef.current = false;
  }, []);

  const releaseWakeWordIfNeeded = useCallback(() => {
    if (pausedWakeWordRef.current) {
      pausedWakeWordRef.current = false;
      releaseMicrophoneAfterSpeech();
    }
  }, []);

  // Browser Web Speech API setup (non-Tauri Chrome/Edge)
  useEffect(() => {
    if (useRecorderMode || !isSupported) {
      return undefined;
    }

    const recognition = createSpeechRecognition({
      lang,
      continuous,
      interimResults,
    });

    if (!recognition) {
      return undefined;
    }

    recognition.onstart = () => {
      setError(null);
      setIsListening(true);
    };

    recognition.onresult = (event) => {
      let finalText = "";
      let interimText = "";

      for (let index = event.resultIndex; index < event.results.length; index += 1) {
        const result = event.results[index];
        const text = result[0]?.transcript || "";

        if (result.isFinal) {
          finalText += `${text} `;
        } else {
          interimText += text;
        }
      }

      if (finalText.trim()) {
        finalTranscriptRef.current = `${finalTranscriptRef.current} ${finalText}`
          .replace(/\s+/g, " ")
          .trim();
        setTranscript(finalTranscriptRef.current);
      }

      setInterimTranscript(interimText);
    };

    recognition.onerror = (event) => {
      if (event.error === "aborted") {
        return;
      }

      console.warn("Speech recognition error:", event.error);
      setError(getErrorMessage(event.error));
      setIsListening(false);
      setInterimTranscript("");
    };

    recognition.onend = () => {
      setIsListening(false);
      setInterimTranscript("");
      releaseWakeWordIfNeeded();
    };

    recognitionRef.current = recognition;

    return () => {
      recognition.onstart = null;
      recognition.onresult = null;
      recognition.onerror = null;
      recognition.onend = null;
      recognition.abort?.();
      recognitionRef.current = null;
      releaseWakeWordIfNeeded();
    };
  }, [lang, continuous, interimResults, isSupported, releaseWakeWordIfNeeded, useRecorderMode]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      cancelledRef.current = true;
      abortControllerRef.current?.abort();
      if (recorderRef.current && recorderRef.current.state !== "inactive") {
        try {
          recorderRef.current.stop();
        } catch {
          // Ignore teardown errors.
        }
      }
      cleanupRecorderResources();
      releaseWakeWordIfNeeded();
    };
  }, [cleanupRecorderResources, releaseWakeWordIfNeeded]);

  const stopRecorder = useCallback(() => {
    if (vadTimerRef.current) {
      window.clearInterval(vadTimerRef.current);
      vadTimerRef.current = null;
    }
    if (maxTimerRef.current) {
      window.clearTimeout(maxTimerRef.current);
      maxTimerRef.current = null;
    }
    const recorder = recorderRef.current;
    if (recorder && recorder.state !== "inactive") {
      try {
        recorder.stop();
      } catch {
        cleanupRecorderResources();
        if (mountedRef.current) {
          setIsListening(false);
          setInterimTranscript("");
        }
        releaseWakeWordIfNeeded();
      }
    }
  }, [cleanupRecorderResources, releaseWakeWordIfNeeded]);

  const startRecorderSession = useCallback(async () => {
    if (recorderActiveRef.current) return;
    recorderActiveRef.current = true;
    cancelledRef.current = false;
    chunksRef.current = [];

    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (permissionError) {
      console.warn("Microphone access error:", permissionError);
      cleanupRecorderResources();
      if (mountedRef.current) {
        setError(
          permissionError?.name === "NotAllowedError" || permissionError?.name === "PermissionDeniedError"
            ? "Microphone access was denied. Allow microphone access for FlexiAura in Windows settings."
            : "No microphone was found or it is in use by another app.",
        );
        setIsListening(false);
        setInterimTranscript("");
      }
      releaseWakeWordIfNeeded();
      return;
    }

    if (cancelledRef.current || !mountedRef.current) {
      stream.getTracks().forEach((track) => track.stop());
      cleanupRecorderResources();
      releaseWakeWordIfNeeded();
      return;
    }

    streamRef.current = stream;
    const mimeType = pickSupportedAudioMimeType();
    let recorder;
    try {
      recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);
    } catch (recorderError) {
      console.warn("MediaRecorder init error:", recorderError);
      cleanupRecorderResources();
      if (mountedRef.current) {
        setError("Could not start audio recording on this device.");
        setIsListening(false);
        setInterimTranscript("");
      }
      releaseWakeWordIfNeeded();
      return;
    }

    const startedAt = Date.now();
    let speechDetected = false;
    let lastSpeechAt = startedAt;

    recorder.ondataavailable = (event) => {
      if (event.data && event.data.size > 0) {
        chunksRef.current.push(event.data);
      }
    };

    recorder.onstop = async () => {
      const recordedChunks = chunksRef.current;
      chunksRef.current = [];
      const blobType = recorder.mimeType || mimeType || "audio/webm";
      const elapsedMs = Date.now() - startedAt;
      const shouldSkip = cancelledRef.current || (!speechDetected && elapsedMs < 300);

      cleanupRecorderResources();

      if (shouldSkip || recordedChunks.length === 0) {
        if (mountedRef.current) {
          if (!cancelledRef.current && !speechDetected) {
            setError("No speech was detected. Please try again.");
          }
          setInterimTranscript("");
          setIsListening(false);
        }
        releaseWakeWordIfNeeded();
        return;
      }

      if (mountedRef.current) {
        setInterimTranscript("Transcribing…");
      }

      const controller = new AbortController();
      abortControllerRef.current = controller;

      try {
        const blob = new Blob(recordedChunks, { type: blobType });
        const text = await transcribeAudioBlob(blob, {
          mode: "command",
          signal: controller.signal,
        });

        if (!mountedRef.current || cancelledRef.current) return;

        if (text) {
          finalTranscriptRef.current = text;
          // Set transcript before flipping isListening=false so auto-send sees it.
          setTranscript(text);
          setError(null);
        } else {
          setError("No speech was detected. Please try again.");
        }
      } catch (transcribeError) {
        if (transcribeError.name === "AbortError") return;
        console.warn("Voice transcription failed:", transcribeError);
        if (mountedRef.current) {
          setError(transcribeError.message || "Could not transcribe voice input.");
        }
      } finally {
        if (abortControllerRef.current === controller) {
          abortControllerRef.current = null;
        }
        if (mountedRef.current) {
          setInterimTranscript("");
          setIsListening(false);
        }
        releaseWakeWordIfNeeded();
      }
    };

    recorderRef.current = recorder;

    // Local RMS silence detection so recording stops automatically after you finish speaking.
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) {
        const audioContext = new AudioCtx();
        const source = audioContext.createMediaStreamSource(stream);
        const analyser = audioContext.createAnalyser();
        analyser.fftSize = 1024;
        source.connect(analyser);
        audioContextRef.current = audioContext;

        const samples = new Uint8Array(analyser.fftSize);
        vadTimerRef.current = window.setInterval(() => {
          analyser.getByteTimeDomainData(samples);
          let sumSquares = 0;
          for (let i = 0; i < samples.length; i += 1) {
            const centered = (samples[i] - 128) / 128;
            sumSquares += centered * centered;
          }
          const rms = Math.sqrt(sumSquares / samples.length);
          const now = Date.now();

          if (rms >= SILENCE_THRESHOLD) {
            speechDetected = true;
            lastSpeechAt = now;
          }

          if (speechDetected && now - lastSpeechAt >= SILENCE_STOP_MS) {
            stopRecorder();
          } else if (!speechDetected && now - startedAt >= NO_SPEECH_TIMEOUT_MS) {
            stopRecorder();
          }
        }, 100);
      }
    } catch {
      // Manual stop button and max timeout still work if Web Audio analysis fails.
    }

    maxTimerRef.current = window.setTimeout(() => {
      stopRecorder();
    }, MAX_RECORDING_MS);

    recorder.start(250);
    if (mountedRef.current) {
      setError(null);
      setInterimTranscript("Listening…");
      setIsListening(true);
    }
  }, [cleanupRecorderResources, releaseWakeWordIfNeeded, stopRecorder]);

  const startListening = useCallback(() => {
    if (!isSupported) {
      setError("Speech recognition is not supported in this environment.");
      return false;
    }

    finalTranscriptRef.current = "";
    setTranscript("");
    setInterimTranscript("");
    setError(null);

    if (useRecorderMode) {
      if (recorderActiveRef.current) {
        return true;
      }
      const hadToPauseWakeWord = requestMicrophoneForSpeech(() => {
        void startRecorderSession();
      });
      if (hadToPauseWakeWord) {
        pausedWakeWordRef.current = true;
      }
      return true;
    }

    const recognition = recognitionRef.current;
    if (!recognition) {
      setError("Speech recognition is not supported in this environment.");
      return false;
    }

    let immediateFailed = false;
    const startNow = () => {
      if (!recognitionRef.current) {
        immediateFailed = true;
        return;
      }
      try {
        recognitionRef.current.start();
      } catch (startError) {
        console.warn("Speech recognition start failed:", startError);
        immediateFailed = true;
        setError(
          startError.name === "InvalidStateError"
            ? "Speech recognition is already listening."
            : `Unable to start speech recognition (${startError.name || "error"}). Please try again.`,
        );
        releaseWakeWordIfNeeded();
      }
    };

    const hadToPauseWakeWord = requestMicrophoneForSpeech(startNow);
    if (hadToPauseWakeWord) {
      pausedWakeWordRef.current = true;
      return true;
    }

    return !immediateFailed;
  }, [isSupported, releaseWakeWordIfNeeded, startRecorderSession, useRecorderMode]);

  const stopListening = useCallback(() => {
    if (useRecorderMode) {
      stopRecorder();
      return;
    }
    try {
      recognitionRef.current?.stop();
    } catch {
      // Ignore stop errors if recognition is already stopped.
    }
  }, [stopRecorder, useRecorderMode]);

  const resetTranscript = useCallback(() => {
    finalTranscriptRef.current = "";
    setTranscript("");
    setInterimTranscript("");
  }, []);

  const clearError = useCallback(() => setError(null), []);

  return {
    isSupported,
    isListening,
    transcript,
    interimTranscript,
    error,
    startListening,
    stopListening,
    resetTranscript,
    clearError,
  };
}
