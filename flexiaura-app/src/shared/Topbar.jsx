
function Topbar({ showHistory, isTools }) {
  return (
    <header className="topbar">

      <div>
        <h2>{isTools ? "Desktop tools" : showHistory ? "History" : "Assistant"}</h2>

        <p>
          {isTools
            ? "Manage approved files and native features"
            : showHistory
            ? "Your previous conversations"
            : "Your personal AI companion"}
        </p>
      </div>

      <div className="connection-status">
        <span className="status-dot"></span>
        System ready
      </div>

    </header>
  );
}

export default Topbar;
