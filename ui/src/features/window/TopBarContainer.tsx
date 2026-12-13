import { useEffect, useRef, useSyncExternalStore } from "react";

import { windowApi as defaultWindowApi } from "../../ipc/client";
import type { AuthStore } from "../auth/authStore";
import type { PreferencesStore } from "../preferences/preferencesStore";
import { SettingsView, SETTINGS_PANEL_ID } from "./SettingsView";
import { useTextMetrics } from "./TextMetricsContext";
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
  /**
   * Whether the settings panel is open. `App` owns it, so it can make the
   * device content behind the panel `inert` while it is.
   */
  settingsOpen: boolean;
  onSettingsOpenChange: (open: boolean) => void;
  /** Replaces the real window controls; tests pass fakes. */
  windowApi?: WindowControls;
}

/**
 * Connects the top bar to the window and the preferences store, and the
 * settings panel to the preferences and the session. The open state of the
 * panel is `App`'s (it is also what makes the device inert): Escape and the
 * panel's Close key close it and put focus back on the settings button; "Log
 * out" closes it without, so the gate that appears takes focus.
 */
export function TopBarContainer({
  preferences,
  auth,
  settingsOpen,
  onSettingsOpenChange,
  windowApi = defaultWindowApi,
}: TopBarContainerProps) {
  const { alwaysOnTop: pinned, accessibleFont, crt } = useSyncExternalStore(
    preferences.subscribe,
    preferences.getState,
  );
  const session = useSyncExternalStore(auth.subscribe, auth.getState);
  const { scale } = useTextMetrics();
  const settingsButton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!settingsOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      onSettingsOpenChange(false);
      settingsButton.current?.focus();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [settingsOpen, onSettingsOpenChange]);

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
        onToggleSettings={() => onSettingsOpenChange(!settingsOpen)}
        onTogglePin={() => void preferences.update({ alwaysOnTop: !pinned })}
        onMinimize={() => void windowApi.minimize().catch(ignoreFailure)}
        onClose={() => void windowApi.close().catch(ignoreFailure)}
      />
      {settingsOpen && (
        <SettingsView
          accessibleFont={accessibleFont}
          crt={crt}
          windowScale={scale}
          // Connected to the sizes the backend offers in the next step (5.67f).
          windowSizeCanChange={false}
          session={session.kind === "connected" ? { account: session.account } : null}
          onToggleAccessibleFont={() => void preferences.update({ accessibleFont: !accessibleFont })}
          onToggleCrt={() => void preferences.update({ crt: !crt })}
          onCycleWindowSize={() => undefined}
          onLogOut={() => {
            onSettingsOpenChange(false);
            void auth.logout();
          }}
          onClose={() => {
            onSettingsOpenChange(false);
            settingsButton.current?.focus();
          }}
        />
      )}
    </>
  );
}
