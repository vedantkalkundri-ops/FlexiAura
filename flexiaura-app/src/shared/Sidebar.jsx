
import { useState } from "react";
import {
  Sparkles,
  Plus,
  MessageCircle,
  History,
  PanelRight,
  Settings,
  ChevronDown,
  User,
} from "lucide-react";

function Sidebar({
  handleNewChat,
  showHistory,
  setShowHistory,
  systemName,
  activeView,
  onOpenAssistant,
  onOpenHistory,
  onOpenSettings,
  showWorkspacePanel,
  onToggleWorkspace,
  onOpenTools,
}) {
  const [showProfileMenu, setShowProfileMenu] = useState(false);
  const displayName = systemName?.trim() || "My Workspace";
  const avatarInitial = Array.from(displayName)[0]?.toLocaleUpperCase() || "?";

  const openSettings = () => {
    setShowProfileMenu(false);
    onOpenSettings();
  };

  return (
    <aside className="sidebar">

      <div className="brand">
        <div className="brand-icon">
          <Sparkles size={22} />
        </div>
        <span>FlexiAura</span>
      </div>

      <button className="new-chat" onClick={handleNewChat}>
        <Plus size={18} />
        New conversation
      </button>

      <div className="nav-section">
        <p className="section-label">WORKSPACE</p>

        <div
          className={`nav-item ${activeView === "assistant" && !showHistory ? "active" : ""}`}
          onClick={onOpenAssistant}
          style={{ cursor: "pointer" }}
        >
          <MessageCircle size={19} />
          <span>Assistant</span>
        </div>

        <div
          className={`nav-item ${activeView === "tools" ? "active" : ""}`}
          onClick={onOpenTools}
          style={{ cursor: "pointer" }}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              onOpenTools();
            }
          }}
        >
          <PanelRight size={19} />
          <span>Desktop tools</span>
        </div>

        <div
          className={`nav-item ${activeView === "assistant" && showHistory ? "active" : ""}`}
          onClick={onOpenHistory}
          style={{ cursor: "pointer" }}
        >
          <History size={19} />
          <span>History</span>
        </div>

        <div
          className={`nav-item ${showWorkspacePanel ? "active" : ""}`}
          onClick={onToggleWorkspace}
          style={{ cursor: "pointer" }}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              onToggleWorkspace();
            }
          }}
        >
          <PanelRight size={19} />
          <span>Workspace</span>
        </div>
      </div>

      <div className="sidebar-bottom">

        <div
          className="nav-item"
          onClick={onOpenSettings}
          style={{ cursor: "pointer" }}
        >
          <Settings size={19} />
          <span>Settings</span>
        </div>

        <div className="profile-wrapper">

          <button
            className="profile profile-trigger"
            type="button"
            onClick={() =>
              setShowProfileMenu((previous) => !previous)
            }
            aria-expanded={showProfileMenu}
          >
            <div className="profile-avatar">{avatarInitial}</div>

            <div className="profile-info">
              <h4 title={displayName}>{displayName}</h4>
              <p>System profile</p>
            </div>

            <ChevronDown
              size={16}
              className={`profile-chevron ${
                showProfileMenu ? "open" : ""
              }`}
            />
          </button>

          {showProfileMenu && (
            <div className="profile-dropdown">

              <div className="profile-dropdown-header">
                <User size={17} />
                <div>
                  <strong>{displayName}</strong>
                  <span> System profile</span>
                </div>
              </div>

              <div className="profile-dropdown-divider" />

              <button
                type="button"
                className="profile-dropdown-item"
                onClick={openSettings}
              >
                <Settings size={17} />
                <span>Settings</span>
              </button>

            </div>
          )}

        </div>

      </div>

    </aside>
  );
}

export default Sidebar;
