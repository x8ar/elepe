import { useEffect, useRef, useState, useSyncExternalStore } from "react";

import { windowApi as defaultWindowApi } from "../../ipc/client";
import type { AuthStore } from "../auth/authStore";
import type { PreferencesStore } from "../preferences/preferencesStore";
import { SettingsView, SETTINGS_PANEL_ID } from "./SettingsView";
import { TopBarView } from "./TopBarView";

/** The window controls the top bar calls. */
export interface WindowControls {
  minimize(): Promise<void>;
  close(): Promise<void>;
}

export interface TopBarContainerProps {
  /** The display preferences; the pin is `alwaysOnTop`. */
  preferences: PreferencesStore;
  /** The one session store of the app, shared with the shelf's gate. */
  auth: AuthStore;
  /** Replaces the real window controls; tests pass fakes. */
  windowApi?: WindowControls;
}

/**
 * Connects the top bar to the window and the preferences store, and the
 * settings panel to the preferences and the session. It owns the open state of
 * the panel: Escape closes it and puts focus back on the settings button; "Log
 * out" closes it without, so the gate that appears takes focus.
 */
export function TopBarContainer({
  preferences,
  auth,
  windowApi = defaultWindowApi,
}: TopBarContainerProps) {
  const { alwaysOnTop: pinned, accessibleFont, crt } = useSyncExternalStore(
    preferences.subscribe,
    preferences.getState,
  );
  const session = useSyncExternalStore(auth.subscribe, auth.getState);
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
    <>
      <TopBarView
        pinned={pinned}
        settingsOpen={settingsOpen}
        settingsControls={settingsOpen ? SETTINGS_PANEL_ID : undefined}
        settingsButtonRef={settingsButton}
        onToggleSettings={() => setSettingsOpen((open) => !open)}
        onTogglePin={() => void preferences.update({ alwaysOnTop: !pinned })}
        onMinimize={() => void windowApi.minimize().catch(ignoreFailure)}
        onClose={() => void windowApi.close().catch(ignoreFailure)}
      />
      {settingsOpen && (
        <SettingsView
          accessibleFont={accessibleFont}
          crt={crt}
          session={session.kind === "connected" ? { account: session.account } : null}
          onToggleAccessibleFont={() => void preferences.update({ accessibleFont: !accessibleFont })}
          onToggleCrt={() => void preferences.update({ crt: !crt })}
          onLogOut={() => {
            setSettingsOpen(false);
            void auth.logout();
          }}
        />
      )}
    </>
  );
}
