import { useEffect, useRef, useState, useSyncExternalStore } from "react";

import { windowApi as defaultWindowApi } from "../../ipc/client";
import type { WindowSizes } from "../../ipc/bindings/WindowSizes";
import type { AuthStore } from "../auth/authStore";
import type { PreferencesStore } from "../preferences/preferencesStore";
import { SettingsView, SETTINGS_PANEL_ID } from "./SettingsView";
import { useTextMetrics } from "./TextMetricsContext";
import { TopBarView } from "./TopBarView";
import { nextWindowScale } from "./windowSize";

/** The window controls the top bar calls. */
export interface WindowControls {
  minimize(): Promise<void>;
  close(): Promise<void>;
  /** The window sizes the display offers, largest first. */
  sizes(): Promise<WindowSizes>;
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
  /**
   * Whether a record is on the platter, which `App` knows from the turntable. It sizes the settings panel (R3-9) and may
   * change while the panel is open.
   */
  recordOn: boolean;
  /** Replaces the real window controls; tests pass fakes. */
  windowApi?: WindowControls;
}

/**
 * Connects the top bar to the window and the preferences store, and the
 * settings panel to the preferences and the session. The open state of the
 * panel is `App`'s (it is also what makes the device inert): Escape and the
 * panel's Close key close it and put focus back on the settings button; "Log
 * out" closes it without, so the gate that appears takes focus.
 *
 * The Window size key shows the multiple the window has (`useTextMetrics().scale`,
 * which is `innerWidth / 200`), never the stored choice, because a smaller
 * monitor can force less than was chosen. The sizes on offer come from the
 * backend (the one source of truth) and are asked for when the panel opens,
 * when the art scale changes while it is open and after each choice. A press
 * sends the next one through the preferences; when they cannot be read, or
 * there is nothing to choose, the key is `aria-disabled`.
 */
export function TopBarContainer({
  preferences,
  auth,
  settingsOpen,
  onSettingsOpenChange,
  recordOn,
  windowApi = defaultWindowApi,
}: TopBarContainerProps) {
  const { alwaysOnTop: pinned, accessibleFont, crt } = useSyncExternalStore(
    preferences.subscribe,
    preferences.getState,
  );
  const session = useSyncExternalStore(auth.subscribe, auth.getState);
  const { scale } = useTextMetrics();
  const settingsButton = useRef<HTMLButtonElement>(null);
  const [multiples, setMultiples] = useState<readonly number[]>([]);
  const [choices, setChoices] = useState(0);

  useEffect(() => {
    if (!settingsOpen) return;
    let current = true;
    windowApi
      .sizes()
      // An answer that is not a list (a backend that does not know the command) offers nothing.
      .then((sizes) => current && setMultiples(Array.isArray(sizes.multiples) ? sizes.multiples : []))
      // The window has nothing to report to the listener: the key is just disabled.
      .catch(() => current && setMultiples([]));
    return () => {
      current = false;
    };
  }, [settingsOpen, scale, choices, windowApi]);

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
          windowSizeCanChange={multiples.length > 1 && multiples.includes(scale)}
          recordOn={recordOn}
          session={session.kind === "connected" ? { account: session.account } : null}
          onToggleAccessibleFont={() => void preferences.update({ accessibleFont: !accessibleFont })}
          onToggleCrt={() => void preferences.update({ crt: !crt })}
          onCycleWindowSize={() => {
            const change = nextWindowScale(multiples, scale);
            if (change) void preferences.update(change).then(() => setChoices((n) => n + 1));
          }}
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
