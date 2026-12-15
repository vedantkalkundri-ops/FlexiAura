import { useEffect, useRef, useState } from "react";
import { MessageCircle, X, Sparkles, Mic, Send } from "lucide-react";
import { useAssistant } from "../../ai-assistant/hooks/useAssistant";
import { useSpeechRecognition } from "../../voice/hooks/useSpeechRecognition";
import "./FloatingAssistant.css";

const STORAGE_KEY = "flexiaura-conversations";

function FloatingAssistant({ onStateChange = () => {} }) {
  const assistant = useAssistant();
  const speech = useSpeechRecognition({ lang: "en-US" });
  const [isOpen, setIsOpen] = useState(false);
  const [message, setMessage] = useState("");
  const popupContentRef = useRef(null);

  useEffect(() => {
    if (speech.transcript) setMessage(speech.transcript);
  }, [speech.transcript]);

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
    setIsOpen(false);
    setMessage("");
    speech.stopListening();
    speech.resetTranscript();
    assistant.startNewSession();
    onStateChange("idle");
  }

  async function sendMessage() {
    const content = message.trim();
    if (!content || assistant.isLoading) return;
    speech.stopListening();
    speech.resetTranscript();
    setMessage("");
    onStateChange("thinking");
    await assistant.sendMessage(content);
    onStateChange("idle");
  }

  return (
    <div className="floating-assistant">
      <button
        className="floating-orb"
        type="button"
        aria-label={isOpen ? "Close Aura chat" : "Open Aura chat"}
        onClick={() => setIsOpen((open) => !open)}
      >
        {isOpen ? <X size={25} /> : <MessageCircle size={25} />}
      </button>

      {isOpen && (
        <div className="assistant-popup">
          <div className="popup-header">
            <div className="popup-brand">
              <div className="aura-small-icon"><Sparkles size={18} /></div>
              <div><h3>FlexiAura</h3><span>Your AI Companion</span></div>
            </div>
            <button className="close-popup" type="button" onClick={closeAura} aria-label="Close chat"><X size={19} /></button>
          </div>

          <div className="popup-content" ref={popupContentRef}>
            <div className="aura-orb"><Sparkles size={30} /></div>
            <h2>Hey, I'm Aura!</h2>
            <p>Your personal desktop assistant.</p>
            <div className="popup-messages" aria-live="polite">
              {assistant.messages.length === 0 && <div className="popup-message assistant">Ask me anything. I can help with questions and everyday tasks.</div>}
              {assistant.messages.map((item) => (
                <div key={item.id} className={`popup-message ${item.role}`}>{item.content}</div>
              ))}
              {assistant.isLoading && <div className="popup-message assistant">Aura is thinking…</div>}
              {assistant.error && <div className="popup-error" role="alert">{assistant.error.message}</div>}
            </div>
          </div>

          <div className="popup-input-area">
            <input
              type="text"
              placeholder={speech.isListening ? "Listening…" : "Ask Aura anything…"}
              value={message}
              onChange={(event) => setMessage(event.target.value)}
              onKeyDown={(event) => { if (event.key === "Enter") void sendMessage(); }}
            />
            <button className="mic-button" type="button" disabled={!speech.isSupported} aria-pressed={speech.isListening} title={speech.isSupported ? "Voice input" : "Voice input is not supported"} onClick={() => speech.isListening ? speech.stopListening() : speech.startListening()}>
              <Mic size={17} />
            </button>
            <button className="popup-send" type="button" disabled={assistant.isLoading || !message.trim()} onClick={() => void sendMessage()} aria-label="Send message">
              <Send size={16} />
            </button>
          </div>
          <div className="popup-footer">Powered by FlexiAura</div>
        </div>
      )}
    </div>
  );
}

export default FloatingAssistant;
