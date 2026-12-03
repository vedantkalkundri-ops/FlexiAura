
import { useState } from "react";
import {
  PanelRight,
  Sparkles,
  CheckCircle2,
  Clock3,
  MessageCircle,
  ChevronDown,
} from "lucide-react";

function WorkspacePanel() {
  const [showAssistantDetails, setShowAssistantDetails] = useState(false);

  return (
    <aside className="context-panel">

      <div className="context-header">
        <h3>Workspace</h3>
        <button className="icon-button" type="button">
          <PanelRight size={18} />
        </button>
      </div>

      {/* AI ASSISTANT CARD */}
      <button
        type="button"
        className={`context-card assistant-card ${
          showAssistantDetails ? "expanded" : ""
        }`}
        onClick={() =>
          setShowAssistantDetails((previous) => !previous)
        }
        aria-expanded={showAssistantDetails}
      >
        <div className="card-icon purple">
          <Sparkles size={19} />
        </div>

        <div className="context-card-heading">
          <h4>AI Assistant</h4>
          <ChevronDown
            size={17}
            className="assistant-chevron"
          />
        </div>

        <p>Your intelligent desktop companion.</p>

        <span className="card-tag">ACTIVE MODULE</span>

        {showAssistantDetails && (
          <div className="assistant-details">
            Aura is ready to assist you with conversations,
            questions and everyday tasks.
          </div>
        )}
      </button>

      {/* SYSTEM STATUS CARD */}
      <div className="context-card">
        <div className="card-icon green">
          <CheckCircle2 size={19} />
        </div>

        <h4>System Status</h4>

        <p>Frontend interface is running.</p>

        <span className="card-tag green-text">
          OPERATIONAL
        </span>
      </div>

      {/* RECENT ACTIVITY */}
      <div className="activity-section">
        <h4>Recent Activity</h4>

        <div className="activity-item">
          <Clock3 size={16} />
          <div>
            <p>Workspace initialized</p>
            <span>Just now</span>
          </div>
        </div>

        <div className="activity-item">
          <MessageCircle size={16} />
          <div>
            <p>Assistant is ready</p>
            <span>Just now</span>
          </div>
        </div>
      </div>

      <div className="context-footer">
        <Sparkles size={16} />
        Powered by FlexiAura
      </div>

    </aside>
  );
}

export default WorkspacePanel;
