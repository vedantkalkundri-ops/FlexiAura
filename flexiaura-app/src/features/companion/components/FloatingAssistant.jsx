
import { useState, useEffect, useRef } from "react";
import {
  MessageCircle,
  X,
  Sparkles,
  Mic,
  Send,
} from "lucide-react";

import "./FloatingAssistant.css";

import {
  getCurrentWindow,
  currentMonitor,
  LogicalPosition,
  LogicalSize,
} from "@tauri-apps/api/window";

const STORAGE_KEY = "flexiaura-conversations";

const getCurrentTime = () =>
  new Date().toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
  });

const createChatId = () =>
  `${Date.now()}-${Math.random().toString(36).slice(2)}`;

function FloatingAssistant({ onStateChange }) {
  const [isOpen, setIsOpen] = useState(false);
  const [message, setMessage] = useState("");

  const [activeChatId, setActiveChatId] = useState(createChatId);

  const [messages, setMessages] = useState([
    {
      sender: "assistant",
      text: "Hey! I'm Aura. How can I help you?",
      time: getCurrentTime(),
    },
  ]);

  const popupContentRef = useRef(null);

  // Save orb conversation to shared history
  useEffect(() => {
    const firstUserMessage = messages.find(
      (item) => item.sender === "user"
    );

    // Do not save empty conversations
    if (!firstUserMessage) return;

    try {
      const savedConversations = JSON.parse(
        localStorage.getItem(STORAGE_KEY) || "[]"
      );

      const conversation = {
        id: activeChatId,
        title: firstUserMessage.text.slice(0, 30),
        messages: messages,
        updatedAt: Date.now(),
        source: "orb",
      };

      const updatedConversations = [
        conversation,
        ...savedConversations.filter(
          (chat) => chat.id !== activeChatId
        ),
      ];

      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify(updatedConversations)
      );
    } catch (error) {
      console.error("Could not save Aura conversation:", error);
    }
  }, [messages, activeChatId]);

  // Automatically scroll to latest message
  useEffect(() => {
    if (popupContentRef.current) {
      popupContentRef.current.scrollTo({
        top: popupContentRef.current.scrollHeight,
        behavior: "smooth",
      });
    }
  }, [messages, isOpen]);

  // Resize and position Aura window
  useEffect(() => {
    const positionAura = async () => {
      try {
        const monitor = await currentMonitor();

        if (!monitor) return;

        const scale = monitor.scaleFactor;
        const workArea = monitor.workArea;

        const width = isOpen ? 420 : 100;
        const height = isOpen ? 650 : 100;

        const x =
          (workArea.position.x + workArea.size.width) / scale -
          width -
          25;

        const y =
          (workArea.position.y + workArea.size.height) / scale -
          height -
          25;

        const auraWindow = getCurrentWindow();

        await auraWindow.setSize(
          new LogicalSize(width, height)
        );

        await auraWindow.setPosition(
          new LogicalPosition(x, y)
        );
      } catch (error) {
        console.error("Could not resize or position Aura:", error);
      }
    };

    positionAura();
  }, [isOpen]);

  // Close Aura and start a fresh conversation next time
  const closeAura = () => {
    setIsOpen(false);
    setMessage("");

    setMessages([
      {
        sender: "assistant",
        text: "Hey! I'm Aura. How can I help you?",
        time: getCurrentTime(),
      },
    ]);

    setActiveChatId(createChatId());
    onStateChange("idle");
  };

  // Send message
  const sendMessage = () => {
    if (!message.trim()) return;

    const currentMessage = message.trim();
    const currentTime = getCurrentTime();

    onStateChange("thinking");

    setMessages((previous) => [
      ...previous,
      {
        sender: "user",
        text: currentMessage,
        time: currentTime,
      },
      {
        sender: "assistant",
        text: "I'm here! My AI brain will be connected soon.",
        time: currentTime,
      },
    ]);

    setMessage("");

    setTimeout(() => {
      onStateChange("speaking");

      setTimeout(() => {
        onStateChange("idle");
      }, 1500);
    }, 1000);
  };

  return (
    <div className="floating-assistant">

      {/* Floating Button */}
      <button
        className="floating-orb"
        onClick={() => {
          if (isOpen) {
            closeAura();
          } else {
            setIsOpen(true);
          }
        }}
      >
        {isOpen ? <X size={25} /> : <MessageCircle size={25} />}
      </button>

      {/* Assistant Popup */}
      {isOpen && (
        <div className="assistant-popup">

          {/* Header */}
          <div className="popup-header">
            <div className="popup-brand">
              <div className="aura-small-icon">
                <Sparkles size={18} />
              </div>

              <div>
                <h3>FlexiAura</h3>
                <span>Your AI Companion</span>
              </div>
            </div>

            <button
              className="close-popup"
              onClick={closeAura}
            >
              <X size={19} />
            </button>
          </div>

          {/* Popup Content */}
          <div
            className="popup-content"
            ref={popupContentRef}
          >
            <div className="aura-orb">
              <Sparkles size={30} />
            </div>

            <h2>Hey, I'm Aura!</h2>

            <p>Your personal desktop assistant.</p>

            {/* Messages */}
            <div className="popup-messages">
              {messages.map((item, index) => (
                <div
                  key={index}
                  className={`popup-message ${item.sender}`}
                >
                  {item.text}
                </div>
              ))}
            </div>
          </div>

          {/* Input Area */}
          <div className="popup-input-area">
            <input
              type="text"
              placeholder="Ask Aura anything..."
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") sendMessage();
              }}
            />

            <button
  className="mic-button"
  title="Voice input (Coming soon)"
  type="button"
  onClick={() => {
    console.log("Voice integration will be added by backend team");
  }}
>
  <Mic size={17} />
</button>

            <button
              className="popup-send"
              onClick={sendMessage}
            >
              <Send size={16} />
            </button>
          </div>

          <div className="popup-footer">
            Powered by FlexiAura
          </div>

        </div>
      )}
    </div>
  );
}

export default FloatingAssistant;
