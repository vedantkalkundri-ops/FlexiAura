import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { emitTo } from "@tauri-apps/api/event";
import { MessageCircle, X, Sparkles, Mic, Send, Volume2, VolumeX, Square } from "lucide-react";
import { useAssistant } from "../../ai-assistant/hooks/useAssistant";
import { useSpeechRecognition } from "../../voice/hooks/useSpeechRecognition";
import { useTextToSpeech } from "../../voice/hooks/useTextToSpeech";
import { useWakeWord } from "../../voice/hooks/useWakeWord";
import "./FloatingAssistant.css";

const STORAGE_KEY = "flexiaura-conversations";
const VOICE_REPLIES_STORAGE_KEY = "flexiaura-voice-replies";

function readVoiceRepliesPreference() {
  try {
    return localStorage.getItem(VOICE_REPLIES_STORAGE_KEY) === "true";
  } catch {
    return false;
  }
}

function saveVoiceRepliesPreference(enabled) {
  try {
    localStorage.setItem(VOICE_REPLIES_STORAGE_KEY, String(enabled));
  } catch {
    // Voice replies still work for the current session if storage is unavailable.
  }
}

function FloatingAssistant({
  onStateChange = () => {},
  showOrb = true,
  renderPopup = true,
  enableWakeWord = true,
  autoStartWakeWord = false,
  initialOpen = false,
  wakeRequest = null,
  wakeStatus = null,
  windowMode = false,
  onCloseRequested,
}) {
  const assistant = useAssistant();
  const speech = useSpeechRecognition({ lang: "en-US" });
  const textToSpeech = useTextToSpeech({ lang: "en-US" });
  const [isOpen, setIsOpen] = useState(initialOpen);
  const [message, setMessage] = useState("");
  const [voiceReplies, setVoiceReplies] = useState(readVoiceRepliesPreference);
  const [speakingMessageId, setSpeakingMessageId] = useState(null);
  const popupContentRef = useRef(null);
  const wakeCaptureRef = useRef(false);
  const manualCaptureRef = useRef(false);
  const speechStartedRef = useRef(false);
  const processedWakeRequestRef = useRef(null);
  const wasSpeakingRef = useRef(false);
  const voiceRepliesRef = useRef(voiceReplies);
  const wakeWord = useWakeWord({
    onWake: handleWake,
    lang: "en-US",
    active: enableWakeWord,
    autoStart: autoStartWakeWord,
  });

  useEffect(() => {
    voiceRepliesRef.current = voiceReplies;
  }, [voiceReplies]);

  useEffect(() => {
    if (renderPopup || !window.__TAURI_INTERNALS__) return;
    emitTo("orb", "wake-status", {
      isListening: wakeWord.isListening,
      error: wakeWord.error,
    }).catch(() => {});
  }, [renderPopup, wakeWord.isListening, wakeWord.error]);

  useEffect(() => {
    if (speech.transcript) setMessage(speech.transcript);
  }, [speech.transcript]);

  useEffect(() => {
    if (!enableWakeWord || !window.__TAURI_INTERNALS__) return undefined;
    let cancelled = false;
    const unlisteners = [];
    Promise.all([
      listen("assistant-popup-opened", () => wakeWord.pause()),
      listen("assistant-popup-closed", () => wakeWord.resume()),
    ]).then((stops) => {
      if (cancelled) stops.forEach((stop) => stop());
      else unlisteners.push(...stops);
    }).catch((error) => console.error("Could not listen for assistant window events:", error));
    return () => {
      cancelled = true;
      unlisteners.forEach((stop) => stop());
    };
  }, [enableWakeWord, wakeWord.pause, wakeWord.resume]);

  useEffect(() => {
    if (wakeRequest && processedWakeRequestRef.current !== wakeRequest.timestamp) {
      processedWakeRequestRef.current = wakeRequest.timestamp;
      handleWake(wakeRequest.command || "");
    }
  }, [wakeRequest]);

  useEffect(() => {
    if (speech.isListening) {
      speechStartedRef.current = true;
      return;
    }

    if (!speechStartedRef.current) return;
    speechStartedRef.current = false;

    if (wakeCaptureRef.current) {
      wakeCaptureRef.current = false;
      if (speech.transcript.trim()) {
        void sendMessage(speech.transcript);
      } else {
        onStateChange("idle");
        wakeWord.resume();
      }
      return;
    }

    if (manualCaptureRef.current) {
      manualCaptureRef.current = false;
      wakeWord.resume();
    }
  }, [speech.isListening, speech.transcript]);

  useEffect(() => {
    if (textToSpeech.isSpeaking) {
      wasSpeakingRef.current = true;
      wakeWord.pause();
      onStateChange("speaking");
      return;
    }

    if (!wasSpeakingRef.current) return;
    wasSpeakingRef.current = false;
    setSpeakingMessageId(null);
    if (!assistant.isLoading && !speech.isListening) {
      onStateChange("idle");
      wakeWord.resume();
    }
  }, [textToSpeech.isSpeaking, assistant.isLoading, speech.isListening]);

  useEffect(() => {
    if (!textToSpeech.error) return;
    wasSpeakingRef.current = false;
    setSpeakingMessageId(null);
    if (!assistant.isLoading && !speech.isListening) {
      onStateChange("idle");
      wakeWord.resume();
    }
  }, [textToSpeech.error, assistant.isLoading, speech.isListening]);

  useEffect(() => {
    popupContentRef.current?.scrollTo({
      top: popupContentRef.current.scrollHeight,
      behavior: "smooth",
    });
  }, [assistant.messages, isOpen]);

  useEffect(() => {
    const firstUserMessage = assistant.messages.find((item) => item.role === "user");
    if (!firstUserMessage) return;
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
      const conversation = {
        id: assistant.sessionId,
        title: firstUserMessage.content.slice(0, 40),
        messages: assistant.messages.map((item) => ({
          sender: item.role,
          text: item.content,
          time: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
        })),
        updatedAt: Date.now(),
      };
      localStorage.setItem(STORAGE_KEY, JSON.stringify([
        conversation,
        ...saved.filter((item) => item.id !== conversation.id),
      ]));
    } catch (error) {
      console.error("Could not save Aura conversation:", error);
    }
  }, [assistant.messages, assistant.sessionId]);

  function closeAura() {
    textToSpeech.stop();
    wasSpeakingRef.current = false;
    setSpeakingMessageId(null);
    if (onCloseRequested) {
      speech.stopListening();
      speech.resetTranscript();
      assistant.startNewSession();
      onCloseRequested();
      onStateChange("idle");
      return;
    }
    setIsOpen(false);
    setMessage("");
    wakeCaptureRef.current = false;
    manualCaptureRef.current = false;
    speech.stopListening();
    speech.resetTranscript();
    assistant.startNewSession();
    if (wakeWord.isEnabled) wakeWord.resume();
    onStateChange("idle");
  }

  function speakReply(item) {
    if (!item?.content?.trim() || !textToSpeech.isSupported) return false;
    wakeWord.pause();
    setSpeakingMessageId(item.id);
    const utterance = textToSpeech.speak(item.content);
    if (!utterance) {
      setSpeakingMessageId(null);
      onStateChange("idle");
      wakeWord.resume();
      return false;
    }
    onStateChange("speaking");
    return true;
  }

  function toggleVoiceReplies() {
    const next = !voiceReplies;
    setVoiceReplies(next);
    saveVoiceRepliesPreference(next);
    if (!next) {
      textToSpeech.stop();
      wasSpeakingRef.current = false;
      setSpeakingMessageId(null);
      if (!assistant.isLoading && !speech.isListening) {
        onStateChange("idle");
        wakeWord.resume();
      }
      return;
    }
    textToSpeech.clearError();
  }

  function handleSpeakMessage(item) {
    if (speakingMessageId === item.id && textToSpeech.isSpeaking) {
      textToSpeech.stop();
      wasSpeakingRef.current = false;
      setSpeakingMessageId(null);
      onStateChange("idle");
      wakeWord.resume();
      return;
    }
    speech.stopListening();
    speakReply(item);
  }

  function handleWake(command) {
    if (!renderPopup && window.__TAURI_INTERNALS__) {
      wakeWord.pause();
      onStateChange(command ? "thinking" : "listening");
      void invoke("set_desktop_orb_expanded", { expanded: true })
        .then(() => emitTo("orb", "wake-assistant", { command }))
        .catch((error) => {
          console.error("Could not show Aura after wake phrase:", error);
          wakeWord.resume();
          onStateChange("idle");
        });
      return;
    }

    textToSpeech.stop();
    wasSpeakingRef.current = false;
    setSpeakingMessageId(null);
    setIsOpen(true);
    setMessage(command);

    if (command) {
      onStateChange("thinking");
      void sendMessage(command);
      return;
    }

    wakeCaptureRef.current = true;
    speechStartedRef.current = false;
    onStateChange("listening");
    window.setTimeout(() => {
      const started = speech.startListening();
      if (!started) {
        wakeCaptureRef.current = false;
        onStateChange("idle");
        wakeWord.resume();
      }
    }, 250);
  }

  async function sendMessage(rawMessage = message) {
    const content = rawMessage.trim();
    if (!content) return;
    if (assistant.isLoading) {
      wakeWord.resume();
      return;
    }
    textToSpeech.stop();
    wasSpeakingRef.current = false;
    setSpeakingMessageId(null);
    wakeWord.pause();
    speech.stopListening();
    speech.resetTranscript();
    wakeCaptureRef.current = false;
    manualCaptureRef.current = false;
    setMessage("");
    onStateChange("thinking");
    const reply = await assistant.sendMessage(content);
    if (reply?.role === "assistant" && voiceRepliesRef.current && textToSpeech.isSupported) {
      speakReply(reply);
      return;
    }
    onStateChange("idle");
    wakeWord.resume();
  }

  function handleVoiceButton() {
    if (speech.isListening) {
      speech.stopListening();
      return;
    }

    textToSpeech.stop();
    wasSpeakingRef.current = false;
    setSpeakingMessageId(null);
    manualCaptureRef.current = true;
    if (!speech.startListening()) {
      manualCaptureRef.current = false;
      wakeWord.resume();
    }
  }

  return (
    <div className={`floating-assistant${windowMode ? " assistant-window-mode" : ""}`}>
      {showOrb && (
        <button
          className="floating-orb"
          type="button"
          aria-label={isOpen ? "Close Aura chat" : "Open Aura chat"}
          onClick={() => setIsOpen((open) => !open)}
        >
          {isOpen ? <X size={25} /> : <MessageCircle size={25} />}
        </button>
      )}

      {renderPopup && isOpen && (
        <div className={`assistant-popup${windowMode ? " assistant-popup-window" : ""}`}>
          <div className="popup-header">
            <div className="popup-brand">
              <div className="aura-small-icon"><Sparkles size={18} /></div>
              <div><h3>FlexiAura</h3><span>Your AI Companion</span></div>
            </div>
            <div className="popup-header-actions">
              <button
                className={`popup-voice-toggle${voiceReplies && textToSpeech.isSupported ? " is-enabled" : ""}${textToSpeech.isSpeaking ? " is-speaking" : ""}`}
                type="button"
                disabled={!textToSpeech.isSupported}
                aria-pressed={voiceReplies && textToSpeech.isSupported}
                aria-label={!textToSpeech.isSupported ? "Voice replies are not supported" : voiceReplies ? "Disable voice replies" : "Enable voice replies"}
                title={!textToSpeech.isSupported ? "Voice replies are not supported in this runtime" : voiceReplies ? "Voice replies on (click to turn off)" : "Voice replies off (click to turn on)"}
                onClick={toggleVoiceReplies}
              >
                {voiceReplies && textToSpeech.isSupported ? <Volume2 size={17} /> : <VolumeX size={17} />}
              </button>
              <button className="close-popup" type="button" onClick={closeAura} aria-label="Close chat"><X size={19} /></button>
            </div>
          </div>

          <div className="popup-content" ref={popupContentRef}>
            <div className="aura-orb"><Sparkles size={30} /></div>
            <h2>Hey, I'm Aura!</h2>
            <p>Your personal desktop assistant.</p>
            <div className="popup-messages" aria-live="polite">
              {assistant.messages.length === 0 && <div className="popup-message assistant">Ask me anything. I can help with questions and everyday tasks.</div>}
              {assistant.messages.map((item) => (
                <div key={item.id} className={`popup-message ${item.role}`}>
                  <div className="popup-message-text">{item.content}</div>
                  {item.role === "assistant" && textToSpeech.isSupported && (
                    <button
                      className={`popup-message-speak${speakingMessageId === item.id && textToSpeech.isSpeaking ? " is-speaking" : ""}`}
                      type="button"
                      aria-label={speakingMessageId === item.id && textToSpeech.isSpeaking ? "Stop speaking reply" : "Speak reply"}
                      title={speakingMessageId === item.id && textToSpeech.isSpeaking ? "Stop speaking" : "Read aloud"}
                      onClick={() => handleSpeakMessage(item)}
                    >
                      {speakingMessageId === item.id && textToSpeech.isSpeaking ? <Square size={11} /> : <Volume2 size={13} />}
                    </button>
                  )}
                </div>
              ))}
              {assistant.isLoading && <div className="popup-message assistant">Aura is thinking…</div>}
              {assistant.error && <div className="popup-error" role="alert">{assistant.error.message}</div>}
              {speech.error && <div className="popup-error" role="alert">{speech.error}</div>}
              {textToSpeech.error && <div className="popup-error" role="alert">{textToSpeech.error}</div>}
            </div>
          </div>

          <div className="popup-input-area">
            <input
              type="text"
              placeholder={speech.isListening ? (speech.interimTranscript || "Listening…") : "Ask Aura anything…"}
              value={message}
              onChange={(event) => setMessage(event.target.value)}
              onKeyDown={(event) => { if (event.key === "Enter") void sendMessage(); }}
            />
            <button className="mic-button" type="button" disabled={!speech.isSupported} aria-pressed={speech.isListening} title={speech.isSupported ? "Voice input" : "Voice input is not supported"} onClick={handleVoiceButton}>
              <Mic size={17} />
            </button>
            <button className="popup-send" type="button" disabled={assistant.isLoading || !message.trim()} onClick={() => void sendMessage()} aria-label="Send message">
              <Send size={16} />
            </button>
          </div>
          {enableWakeWord && <div className="wake-control">
            <div className="wake-copy">
              <strong>Hey Aura</strong>
              <span>{wakeWord.error || (!wakeWord.isSupported ? "Voice wake-up is unsupported in this runtime" : wakeWord.isListening ? "Listening for the wake phrase" : wakeWord.isEnabled ? "Wake phrase is on" : "Enable voice wake-up")}</span>
            </div>
            <button
              className="wake-toggle"
              type="button"
              disabled={!wakeWord.isSupported}
              aria-pressed={wakeWord.isEnabled}
              onClick={() => wakeWord.isEnabled && !wakeWord.error ? wakeWord.disable() : wakeWord.enable()}
            >
              {wakeWord.isEnabled && !wakeWord.error ? "Turn off" : wakeWord.isEnabled ? "Retry" : "Enable"}
            </button>
          </div>}
          <div className="popup-footer">
            {windowMode && wakeStatus?.error ? wakeStatus.error : "Powered by FlexiAura"}
          </div>
        </div>
      )}
    </div>
  );
}

export default FloatingAssistant;
