import { useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { MessageCircle, Sparkles } from "lucide-react";
import { useEffect } from "react";
import FloatingAssistant from "./FloatingAssistant";
import "./DesktopOrb.css";

export default function DesktopOrb() {
  const [isExpanded, setIsExpanded] = useState(false);
  const [wakeRequest, setWakeRequest] = useState(null);
  const [wakeStatus, setWakeStatus] = useState({ isListening: false, error: "" });

  useEffect(() => {
    let unlisten;
    let cancelled = false;
    Promise.all([
      listen("wake-assistant", (event) => {
        setWakeRequest({ command: event.payload?.command || "", timestamp: Date.now() });
        setIsExpanded(true);
      }),
      listen("wake-status", (event) => setWakeStatus(event.payload || { isListening: false, error: "" })),
    ]).then((stopListening) => {
      if (cancelled) stopListening.forEach((stop) => stop());
      else unlisten = () => stopListening.forEach((stop) => stop());
    }).catch((error) => console.error("Could not listen for wake events:", error));
    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, []);

  async function expandAssistant() {
    setIsExpanded(true);
    try {
      await invoke("set_desktop_orb_expanded", { expanded: true });
    } catch (error) {
      console.error("Could not expand the Aura assistant window:", error);
      setIsExpanded(false);
    }
  }

  async function collapseAssistant() {
    setIsExpanded(false);
    setWakeRequest(null);
    try {
      await invoke("set_desktop_orb_expanded", { expanded: false });
    } catch (error) {
      console.error("Could not collapse the Aura assistant window:", error);
    }
  }

  return (
    <main className={`desktop-orb-root${isExpanded ? " is-expanded" : ""}`}>
      {isExpanded ? (
        <FloatingAssistant
          showOrb={false}
          renderPopup
          enableWakeWord={false}
          windowMode
          initialOpen
          wakeRequest={wakeRequest}
          wakeStatus={wakeStatus}
          onCloseRequested={() => void collapseAssistant()}
        />
      ) : (
        <button
          className="desktop-orb-button"
          type="button"
          aria-label="Open FlexiAura assistant"
          title={wakeStatus.error || (wakeStatus.isListening ? "Hey Aura is listening. Click to open the assistant." : "Open FlexiAura assistant")}
          onClick={() => void expandAssistant()}
        >
          <span className="desktop-orb-sparkle"><Sparkles size={15} /></span>
          <MessageCircle size={27} />
        </button>
      )}
    </main>
  );
}
