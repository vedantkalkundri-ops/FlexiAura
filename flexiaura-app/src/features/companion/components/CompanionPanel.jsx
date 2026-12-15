
import { Zap, Mic } from "lucide-react";
import PixelCat from "./PixelCat";

function CompanionPanel({
  companionState,
  handleWhatCanYouDo,
  handleTalkToAura,
  notice,
}) {
  return (
    <section className="companion-section">

      <div className="companion-heading">
        <span className="live-dot"></span>
        YOUR COMPANION
      </div>

      <PixelCat state={companionState} />

      <h1 className="companion-name">Aura</h1>

      <p className="companion-description">
        Your little companion, always by your side.
      </p>

      {notice && <p className="companion-notice">{notice}</p>}

      <div className="companion-status">
        <span className="status-dot"></span>

        {companionState === "idle" && "Idle · Ready to help"}
        {companionState === "listening" && "Listening to you..."}
        {companionState === "thinking" && "Aura is thinking..."}
        {companionState === "speaking" && "Aura is speaking..."}
        {companionState === "sleeping" && "Aura is sleeping..."}
      </div>

      {/* QUICK ACTIONS */}
      <div className="quick-actions">

        <button onClick={handleWhatCanYouDo}>
          <Zap size={16} />
          What can you do?
        </button>

        <button onClick={handleTalkToAura}>
          <Mic size={16} />
          Talk to Aura
        </button>

      </div>

    </section>
  );
}

export default CompanionPanel;
