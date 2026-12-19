import { useEffect, useMemo, useRef, useState } from "react";
import { useAssistant } from "../ai-assistant/hooks/useAssistant";
import { useSpeechRecognition } from "../voice/hooks/useSpeechRecognition";
import { useTextToSpeech } from "../voice/hooks/useTextToSpeech";
import ChatPanel from "./ChatPanel";

const STORAGE_KEY = "flexiaura-conversations";

function readConversations() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
    return Array.isArray(saved) ? saved : [];
  } catch {
    return [];
  }
}

function toChatMessages(messages) {
  return messages.map((item) => ({
    sender: item.role,
    text: item.content,
    time: item.time || "",
  }));
}

export default function ConnectedChatPanel({ showHistory, setShowHistory, newChatToken }) {
  const assistant = useAssistant();
  const speech = useSpeechRecognition({ lang: "en-US" });
  const textToSpeech = useTextToSpeech({ lang: "en-US" });
  const [voiceReplies, setVoiceReplies] = useState(false);
  const [historySearch, setHistorySearch] = useState("");
  const [conversations, setConversations] = useState(readConversations);
  const [selectedConversation, setSelectedConversation] = useState(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const pendingMessage = useRef("");
  const lastNewChatToken = useRef(newChatToken);
  const messagesEndRef = useRef(null);
  const lastSpokenMessage = useRef(null);

  useEffect(() => {
    if (speech.transcript) setMessage(speech.transcript);
  }, [speech.transcript]);

  useEffect(() => {
    const lastMessage = assistant.messages[assistant.messages.length - 1];
    if (voiceReplies && lastMessage?.role === "assistant" && lastMessage.id !== lastSpokenMessage.current) {
      lastSpokenMessage.current = lastMessage.id;
      textToSpeech.speak(lastMessage.content);
    }
  }, [assistant.messages, voiceReplies, textToSpeech.speak]);

  const filteredConversations = useMemo(() => {
    const query = historySearch.trim().toLowerCase();
    if (!query) return conversations;
    return conversations.filter((chat) => chat.title.toLowerCase().includes(query));
  }, [conversations, historySearch]);

  useEffect(() => {
    if (!assistant.messages.length) return;
    const firstUserMessage = assistant.messages.find((item) => item.role === "user");
    if (!firstUserMessage) return;

    const conversation = {
      id: assistant.sessionId,
      title: firstUserMessage.content.slice(0, 40) || "New conversation",
      messages: assistant.messages.map((item) => ({
        sender: item.role,
        text: item.content,
        time: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
      })),
      updatedAt: Date.now(),
    };
    setConversations((current) => [conversation, ...current.filter((chat) => chat.id !== conversation.id)]);
  }, [assistant.messages, assistant.sessionId]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(conversations));
    } catch (storageError) {
      console.error("Could not save conversation history:", storageError);
    }
  }, [conversations]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [assistant.messages, selectedConversation]);

  useEffect(() => {
    if (!pendingMessage.current) return;
    const queuedMessage = pendingMessage.current;
    pendingMessage.current = "";
    void assistant.sendMessage(queuedMessage);
  }, [assistant.sessionId]);

  useEffect(() => {
    if (lastNewChatToken.current === newChatToken) return;
    lastNewChatToken.current = newChatToken;
    handleNewChat();
  }, [newChatToken]);

  function handleNewChat() {
    textToSpeech.stop();
    speech.resetTranscript();
    lastSpokenMessage.current = null;
    setSelectedConversation(null);
    setShowHistory(false);
    setMessage("");
    setError("");
    assistant.startNewSession();
  }

  function handleSendMessage() {
    const content = message.trim();
    if (!content || assistant.isLoading) return;
    speech.stopListening();
    speech.resetTranscript();
    setMessage("");
    setError("");
    if (selectedConversation) {
      pendingMessage.current = content;
      setSelectedConversation(null);
      assistant.startNewSession();
      return;
    }
    void assistant.sendMessage(content);
  }

  function handleDeleteConversation(id) {
    setConversations((current) => current.filter((chat) => chat.id !== id));
    if (selectedConversation?.id === id) setSelectedConversation(null);
  }

  const shownMessages = selectedConversation
    ? selectedConversation.messages
    : toChatMessages(assistant.messages);

  return (
    <div className="connected-chat">
      <ChatPanel
        showHistory={showHistory}
        handleNewChat={handleNewChat}
        historySearch={historySearch}
        setHistorySearch={setHistorySearch}
        conversations={conversations}
        filteredConversations={filteredConversations}
        handleOpenConversation={(conversation) => {
          setSelectedConversation(conversation);
          setShowHistory(false);
        }}
        handleDeleteConversation={handleDeleteConversation}
        messages={shownMessages}
        messagesEndRef={messagesEndRef}
        message={message}
        setMessage={setMessage}
        sendMessage={handleSendMessage}
        isTyping={assistant.isLoading}
        onVoiceToggle={() => speech.isListening ? speech.stopListening() : speech.startListening()}
        isListening={speech.isListening}
        isVoiceSupported={speech.isSupported}
        voiceReplies={voiceReplies && textToSpeech.isSupported}
        onToggleVoiceReplies={() => setVoiceReplies((enabled) => !enabled)}
      />
      {(assistant.error || speech.error || error) && (
        <div className="chat-error" role="alert">
          <span>{error || speech.error || assistant.error?.message}</span>
          <button type="button" onClick={() => { setError(""); speech.clearError(); assistant.clearError(); }}>Dismiss</button>
        </div>
      )}
    </div>
  );
}
