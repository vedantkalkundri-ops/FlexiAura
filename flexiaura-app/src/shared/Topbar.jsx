
function Topbar({ showHistory }) {
  return (
    <header className="topbar">

      <div>
        <h2>{showHistory ? "History" : "Assistant"}</h2>

        <p>
          {showHistory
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
