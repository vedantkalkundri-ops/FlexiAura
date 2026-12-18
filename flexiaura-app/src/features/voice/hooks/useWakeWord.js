import { useCallback, useEffect, useRef, useState } from "react";
import { createSpeechRecognition, isSpeechRecognitionSupported } from "../services/voiceService.js";

const PREFERENCE_KEY = "flexiaura-wake-phrase-enabled";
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
  const isSupported = isSpeechRecognitionSupported();
  const [isEnabled, setIsEnabled] = useState(readPreference);
  const [isListening, setIsListening] = useState(false);
  const [error, setError] = useState("");
  const recognitionRef = useRef(null);
  const enabledRef = useRef(false);
  const pausedRef = useRef(false);
  const wakeResultRef = useRef(null);
  const onWakeRef = useRef(onWake);
  const restartTimerRef = useRef(null);

  useEffect(() => {
    onWakeRef.current = onWake;
  }, [onWake]);

  const startRecognition = useCallback(() => {
    if (!enabledRef.current || pausedRef.current || !recognitionRef.current) return;
    try {
      recognitionRef.current.start();
    } catch (startError) {
      if (startError.name !== "InvalidStateError") {
        setError("Could not start wake listening. Check microphone access and try again.");
      }
    }
  }, []);

  const enable = useCallback(() => {
    if (!active) return false;
    if (!isSupported) {
      setError("Wake listening is not supported by this desktop runtime.");
      return false;
    }

    let recognition = recognitionRef.current;
    if (!recognition) {
      recognition = createSpeechRecognition({ lang, continuous: true, interimResults: true });
      if (!recognition) {
        setError("Wake listening is not supported by this desktop runtime.");
        return false;
      }

      recognition.onstart = () => {
        setError("");
        setIsListening(true);
      };

      recognition.onresult = (event) => {
        const transcript = Array.from(event.results)
          .map((result) => result[0]?.transcript || "")
          .join(" ")
          .replace(/\s+/g, " ")
          .trim();
        const wakePattern = /\bhey[\s,!.?;:-]+(?:aura|aurora|ora|laura)\b[\s,!.?;:-]*/i;
        const match = wakePattern.exec(transcript);

        if (!match || wakeResultRef.current !== null) return;

        const command = transcript.slice(match.index + match[0].length).trim();
        wakeResultRef.current = command;
        pausedRef.current = true;
        recognition.stop();
      };

      recognition.onerror = (event) => {
        if (event.error === "aborted" || event.error === "no-speech") return;
        if (event.error === "not-allowed" || event.error === "service-not-allowed") {
          enabledRef.current = false;
          setIsEnabled(false);
          savePreference(false);
          setError("Microphone access was denied. Allow microphone access to enable Hey Aura.");
          return;
        }
        setError(event.error === "network"
          ? "Wake listening needs a network connection. It will retry automatically."
          : "Wake listening stopped unexpectedly. It will retry automatically.");
      };

      recognition.onend = () => {
        setIsListening(false);

        if (wakeResultRef.current !== null) {
          const command = wakeResultRef.current;
          wakeResultRef.current = null;
          onWakeRef.current?.(command);
          return;
        }

        if (enabledRef.current && !pausedRef.current) {
          restartTimerRef.current = window.setTimeout(startRecognition, 700);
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
  }, [active, isSupported, lang, startRecognition]);

  const disable = useCallback(() => {
    enabledRef.current = false;
    pausedRef.current = true;
    wakeResultRef.current = null;
    setIsEnabled(false);
    setIsListening(false);
    savePreference(false);
    if (restartTimerRef.current) window.clearTimeout(restartTimerRef.current);
    recognitionRef.current?.stop();
  }, []);

  const pause = useCallback(() => {
    pausedRef.current = true;
    if (restartTimerRef.current) window.clearTimeout(restartTimerRef.current);
    recognitionRef.current?.stop();
  }, []);

  const resume = useCallback(() => {
    if (!enabledRef.current) return;
    pausedRef.current = false;
    restartTimerRef.current = window.setTimeout(startRecognition, 500);
  }, [startRecognition]);

  useEffect(() => {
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
      enabledRef.current = false;
      pausedRef.current = true;
      if (restartTimerRef.current) window.clearTimeout(restartTimerRef.current);
      recognitionRef.current?.abort?.();
      recognitionRef.current = null;
    };
  }, [active, autoStart, enable, isSupported]);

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
