
import {
  MessageCircle,
  Plus,
  Sparkles,
  Trash2,
  Paperclip,
  Mic,
  Send,
} from "lucide-react";

function ChatPanel({
  showHistory,
  handleNewChat,
  historySearch,
  setHistorySearch,
  conversations,
  filteredConversations,
  handleOpenConversation,
  handleDeleteConversation,
  messages,
  messagesEndRef,
  message,
  setMessage,
  sendMessage,
  isTyping,
  onVoiceToggle,
  isListening,
  isVoiceSupported,
  voiceReplies,
  onToggleVoiceReplies,
}) {
  return (
    <section className="chat-section">

      <div className="chat-header">

        <div className="chat-title">
          <div className="chat-avatar">
            <Sparkles size={18} />
          </div>

          <div>
            <h3>
              {showHistory
                ? "Conversation History"
                : "Chat with Aura"}
            </h3>
            <p>
              {showHistory
                ? "Your saved chats"
                : "AI conversation"}
            </p>
          </div>
        </div>

        <button
          className="icon-button"
          onClick={handleNewChat}
        >
          <Plus size={19} />
        </button>

      </div>

      {/* MESSAGES AND HISTORY AREA */}
      <div className="messages-area">

        {showHistory ? (

          <div className="history-view">

            <h2>Conversation History</h2>
            <p>Your previous conversations</p>

            <input
              type="text"
              placeholder="Search conversations..."
              value={historySearch}
              onChange={(e) => setHistorySearch(e.target.value)}
              className="history-search"
            />

            {conversations.length === 0 ? (

              <p>No conversations saved yet.</p>

            ) : (

              filteredConversations.map((chat) => (
                <div className="history-item" key={chat.id}>

                  <button
                    className="history-open-button"
                    onClick={() => handleOpenConversation(chat)}
                  >
                    <MessageCircle size={18} />
                    <span>{chat.title}</span>
                  </button>

                  <button
                    className="history-delete-button"
                    onClick={() => handleDeleteConversation(chat.id)}
                    title="Delete conversation"
                  >
                    <Trash2 size={17} />
                  </button>

                </div>
              ))

            )}

          </div>

        ) : (

          <>
          
{messages.length === 0 ? (

  <div className="welcome-screen">

    <div className="welcome-avatar">
      <Sparkles size={34} />
      <div className="welcome-avatar-glow"></div>
    </div>

    <h1>Hey! I'm <span>Aura.</span></h1>

    <p className="welcome-description">
      Your personal AI companion. I'm here to help you
      think, create, learn and get things done.
    </p>

    <div className="welcome-prompts">

      <p className="prompts-heading">TRY ASKING ME</p>

      <button
        className="welcome-prompt"
        onClick={() => setMessage("What can you help me with?")}
      >
        <Sparkles size={18} />
        <span>
          <strong>Explore Aura</strong>
          <small>Discover what I can do</small>
        </span>
      </button>

      <button
        className="welcome-prompt"
        onClick={() => setMessage("Help me plan my day.")}
      >
        <MessageCircle size={18} />
        <span>
          <strong>Plan my day</strong>
          <small>Organize tasks and priorities</small>
        </span>
      </button>

      <button
        className="welcome-prompt"
        onClick={() => setMessage("Teach me something interesting.")}
      >
        <Sparkles size={18} />
        <span>
          <strong>Learn something</strong>
          <small>Explore a new topic with me</small>
        </span>
      </button>

    </div>

  </div>

) : (

  <>
    <div className="date-divider">
      <span>TODAY</span>
    </div>

    {messages.map((item, index) => (

      <div
        key={index}
        className={`message-row ${item.sender}`}
      >

        {item.sender === "assistant" && (
          <div className="message-avatar">
            <Sparkles size={15} />
          </div>
        )}

        <div className="message-content">
          <div className="message-bubble">
            {item.text}
          </div>

          <small className="message-time">
            {item.time || ""}
          </small>
        </div>

      </div>

    ))}

  </>

)}


{isTyping && (
  <div className="message-row assistant typing-row">
    <div className="message-avatar">
      <Sparkles size={15} />
    </div>

    <div className="message-content">
      <div className="typing-bubble">
        <div className="typing-dots">
          <span></span>
          <span></span>
          <span></span>
        </div>
        <small>Aura is thinking...</small>
      </div>
    </div>
  </div>
)}


            <div ref={messagesEndRef} />

          </>

        )}

      </div>

      {/* CHAT INPUT - HIDDEN IN HISTORY VIEW */}
      {!showHistory && (

        <div className="chat-input-area">

          <div className="input-box">

            <button className="input-icon">
              <Paperclip size={18} />
            </button>

            <input
              type="text"
              placeholder="Ask Aura anything..."
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") sendMessage();
              }}
            />

            <button className="input-icon" type="button" onClick={onVoiceToggle} disabled={!isVoiceSupported} aria-pressed={isListening} title={isVoiceSupported ? (isListening ? "Stop voice input" : "Start voice input") : "Voice input is not supported"}>
              <Mic size={18} />
            </button>

            <button
              className="send-button"
              onClick={sendMessage}
            >
              <Send size={17} />
            </button>

          </div>

          <p className="input-footer">
            {isListening ? "Listening…" : "Aura can make mistakes. Verify important information."}
          </p>
          <label className="chat-voice-replies">
            <input type="checkbox" checked={voiceReplies} onChange={onToggleVoiceReplies} />
            Speak AI replies
          </label>

        </div>

      )}

    </section>
  );
}

export default ChatPanel;
