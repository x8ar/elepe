import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { App } from "./App";
import { ScreenReady } from "./features/screen/ScreenReady";
import { tellScreenFailed } from "./features/screen/screenSignals";
import { trackArtScale } from "./features/window/artScale";
import { trackTextSize } from "./features/window/textSize";
import { startPreferences } from "./features/preferences/startPreferences";
import { preferencesApi } from "./ipc/client";
import "./styles/tokens.css";
import "./styles/base.css";

const root = document.getElementById("root");
if (!root) throw new Error("Missing #root element");

// One art pixel in CSS pixels, from the window the shell sized to 200 N x 300 N.
trackArtScale(window, document.documentElement);
// The text size that keeps every glyph edge on a whole device pixel (rule T-B).
trackTextSize(window, document.documentElement);

// The saved font and CRT choices are on the root before the first render, so
// the first frame already looks right. A failed load keeps the defaults.
void startPreferences(preferencesApi, document.documentElement).then((preferences) => {
  createRoot(root, { onUncaughtError: tellScreenFailed }).render(
    <StrictMode>
      <App preferences={preferences} />
      <ScreenReady />
    </StrictMode>,
  );
});
