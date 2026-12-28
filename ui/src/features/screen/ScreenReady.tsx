import { useEffect, useRef } from "react";

import { tellScreenReady } from "./screenSignals";

/**
 * Draws nothing. It stands beside the app, so its effect runs after the first
 * commit, and never runs when the app cannot be drawn. Not an animation frame:
 * none comes for a window that is covered or minimised.
 */
export function ScreenReady(): null {
  // StrictMode runs an effect twice, and once is enough.
  const told = useRef(false);
  useEffect(() => {
    if (told.current) return;
    told.current = true;
    tellScreenReady();
  }, []);
  return null;
}
