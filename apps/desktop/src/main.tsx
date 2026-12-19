import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import { blockWebviewShortcuts, TextActions } from "./foundation/TextActions";
import "./index.css";
import "./work/workbench.css";

// Block the WebView menu even during loading and in portals. Application
// menus still receive the event, and Tauri disables devtools independently.
window.addEventListener("contextmenu", event => event.preventDefault(), true);
window.addEventListener("keydown", blockWebviewShortcuts, true);

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <App />
    <TextActions />
  </React.StrictMode>,
);
