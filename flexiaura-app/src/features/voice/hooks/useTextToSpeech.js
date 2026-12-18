import { useCallback, useEffect, useRef, useState } from "react";
import {
  isSpeechSynthesisSupported,
  speakText,
  stopSpeaking,
} from "../services/voiceService";

export function useTextToSpeech({ lang = "en-US", rate = 1, pitch = 1 } = {}) {
  const isSupported = isSpeechSynthesisSupported();
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [error, setError] = useState(null);
  const activeUtteranceRef = useRef(null);

  const speak = useCallback(
    (text) => {
      if (isMuted || !text?.trim()) {
        return null;
      }

      if (!isSupported) {
        setError("Speech output is not supported in this environment.");
        return null;
      }

      setError(null);

      const utterance = speakText(text, {
        lang,
        rate,
        pitch,
        onStart: () => {
          if (activeUtteranceRef.current === utterance) {
            setIsSpeaking(true);
          }
        },
        onEnd: () => {
          if (activeUtteranceRef.current === utterance) {
            activeUtteranceRef.current = null;
            setIsSpeaking(false);
          }
        },
        onError: (eventError) => {
          if (eventError === "canceled" || eventError === "interrupted") {
            return;
          }

          if (activeUtteranceRef.current === utterance) {
            activeUtteranceRef.current = null;
            setError("Unable to play the spoken response.");
            setIsSpeaking(false);
          }
        },
      });

      activeUtteranceRef.current = utterance;
      return utterance;
    },
    [isMuted, isSupported, lang, pitch, rate],
  );

  const stop = useCallback(() => {
    activeUtteranceRef.current = null;
    stopSpeaking();
    setIsSpeaking(false);
  }, []);

  const toggleMute = useCallback(() => {
    setIsMuted((previous) => {
      if (!previous) {
        activeUtteranceRef.current = null;
        stopSpeaking();
        setIsSpeaking(false);
      }

      return !previous;
    });
  }, []);

  const clearError = useCallback(() => setError(null), []);

  useEffect(() => {
    return () => {
      activeUtteranceRef.current = null;
      stopSpeaking();
    };
  }, []);

  return {
    isSupported,
    isSpeaking,
    isMuted,
    error,
    speak,
    stop,
    toggleMute,
    clearError,
  };
}
