import React from "react";
import ReactDOM from "react-dom/client";
import { getCurrentWindow } from "@tauri-apps/api/window";
import App from "./App";
import DesktopOrb from "./features/companion/components/DesktopOrb";

const isDesktopOrb = Boolean(
  window.__TAURI_INTERNALS__ && getCurrentWindow().label === "orb",
);

ReactDOM.createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    {isDesktopOrb ? <DesktopOrb /> : <App />}
  </React.StrictMode>,
);
