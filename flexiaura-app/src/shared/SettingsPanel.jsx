
import { useState } from "react";
import {
  X,
  Palette,
  Bot,
  Bell,
  Info,
  Moon,
  Sun,
  Check,
} from "lucide-react";

function SettingsPanel({ isOpen, onClose, theme, setTheme }) {
  const [responseStyle, setResponseStyle] = useState("friendly");
  const [notifications, setNotifications] = useState(true);

  if (!isOpen) return null;

  return (
    <div className="settings-overlay" onClick={onClose}>

      <div
        className="settings-modal"
        onClick={(e) => e.stopPropagation()}
      >

        {/* HEADER */}
        <div className="settings-header">
          <div>
            <h2>Settings</h2>
            <p>Customize your FlexiAura experience</p>
          </div>

          <button
            className="settings-close"
            onClick={onClose}
          >
            <X size={20} />
          </button>
        </div>

        {/* APPEARANCE */}
        <div className="settings-section">
          <div className="settings-section-title">
            <Palette size={19} />
            <h3>Appearance</h3>
          </div>

          <p>Choose your preferred theme.</p>

          <div className="settings-options">

            <button
              className={`settings-option ${theme === "dark" ? "selected" : ""}`}
              onClick={() => setTheme("dark")}
            >
              <Moon size={19} />
              Dark
              {theme === "dark" && <Check size={16} />}
            </button>

            <button
              className={`settings-option ${theme === "light" ? "selected" : ""}`}
              onClick={() => setTheme("light")}
            >
              <Sun size={19} />
              Light
              {theme === "light" && <Check size={16} />}
            </button>

          </div>
        </div>

        {/* ASSISTANT PREFERENCES */}
        <div className="settings-section">
          <div className="settings-section-title">
            <Bot size={19} />
            <h3>Assistant Preferences</h3>
          </div>

          <p>Choose how Aura communicates with you.</p>

          <select
            className="settings-select"
            value={responseStyle}
            onChange={(e) => setResponseStyle(e.target.value)}
          >
            <option value="friendly">Friendly</option>
            <option value="professional">Professional</option>
            <option value="casual">Casual</option>
          </select>
        </div>

        {/* NOTIFICATIONS */}
        <div className="settings-section">
          <div className="settings-section-title">
            <Bell size={19} />
            <h3>Notifications</h3>
          </div>

          <div className="settings-toggle-row">
            <span>Enable notifications</span>

            <button
              className={`settings-toggle ${notifications ? "active" : ""}`}
              onClick={() => setNotifications(!notifications)}
              aria-label="Toggle notifications"
            >
              <span />
            </button>
          </div>
        </div>

        {/* ABOUT */}
        <div className="settings-section">
          <div className="settings-section-title">
            <Info size={19} />
            <h3>About FlexiAura</h3>
          </div>

          <p>Your intelligent desktop companion.</p>
          <span className="settings-version">Version 1.0.0</span>
        </div>

        {/* FOOTER */}
        <div className="settings-footer">
          <button
            className="settings-done"
            onClick={onClose}
          >
            Done
          </button>
        </div>

      </div>
    </div>
  );
}

export default SettingsPanel;
