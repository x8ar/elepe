import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { App } from "./App";
import { startPreferences } from "./features/preferences/startPreferences";
import { preferencesApi } from "./ipc/client";
import "./styles/tokens.css";
import "./styles/base.css";

const root = document.getElementById("root");
if (!root) throw new Error("Missing #root element");

// The saved font and CRT choices are on the root before the first render, so
// the first frame already looks right. A failed load keeps the defaults.
void startPreferences(preferencesApi, document.documentElement).then(() => {
  createRoot(root).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
});
