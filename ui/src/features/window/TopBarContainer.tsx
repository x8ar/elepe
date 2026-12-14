import { useEffect, useRef, useState, useSyncExternalStore } from "react";

import { windowApi as defaultWindowApi } from "../../ipc/client";
import type { PreferencesStore } from "../preferences/preferencesStore";
import { TopBarView } from "./TopBarView";

/** The window controls the top bar calls. */
export interface WindowControls {
  minimize(): Promise<void>;
  close(): Promise<void>;
}

export interface TopBarContainerProps {
  /** The display preferences; the pin is `alwaysOnTop`. */
  preferences: PreferencesStore;
  /** Replaces the real window controls; tests pass fakes. */
  windowApi?: WindowControls;
}

/**
 * Connects the top bar to the window and the preferences store. It owns the
 * open state of the settings panel: Escape closes it and puts focus back on the
 * settings button. The panel itself is mounted with the display (a later task).
 */
export function TopBarContainer({
  preferences,
  windowApi = defaultWindowApi,
}: TopBarContainerProps) {
  const pinned = useSyncExternalStore(
    preferences.subscribe,
    () => preferences.getState().alwaysOnTop,
  );
  const [settingsOpen, setSettingsOpen] = useState(false);
  const settingsButton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!settingsOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setSettingsOpen(false);
      settingsButton.current?.focus();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [settingsOpen]);

  // A control the window refuses has nothing to report to the user: the window
  // is simply still there.
  const ignoreFailure = () => undefined;

  return (
    <TopBarView
      pinned={pinned}
      settingsOpen={settingsOpen}
      settingsButtonRef={settingsButton}
      onToggleSettings={() => setSettingsOpen((open) => !open)}
      onTogglePin={() => void preferences.update({ alwaysOnTop: !pinned })}
      onMinimize={() => void windowApi.minimize().catch(ignoreFailure)}
      onClose={() => void windowApi.close().catch(ignoreFailure)}
    />
  );
}
