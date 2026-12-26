import { useEffect, useRef, useState, useSyncExternalStore } from "react";

import { logApi as defaultLogApi, windowApi as defaultWindowApi } from "../../ipc/client";
import type { WindowSizes } from "../../ipc/bindings/WindowSizes";
import type { AuthStore } from "../auth/authStore";
import { clientIdRow, type ClientIdRow, type SetupStore } from "../auth/setupStore";
import { SETTINGS_LINE } from "../auth/setupTexts";
import type { PreferencesStore } from "../preferences/preferencesStore";
import { isEscapePress } from "./escape";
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

/** The log calls Settings makes. */
export interface LogControls {
  /** Shows the log folder in the file manager. */
  openFolder(): Promise<void>;
}

export interface TopBarContainerProps {
  /** The display preferences; the pin is `alwaysOnTop`. */
  preferences: PreferencesStore;
  /** The one session store of the app, shared with the shelf's gate. */
  auth: AuthStore;
  /** The set up over that store: the Client ID row opens its box. */
  setup: Pick<SetupStore, "openChange">;
  /** Whether a record is on the platter, with the session screen behind it. */
  recordOn: boolean;
  /** The Client ID row closed the panel for the session screen, which takes focus. */
  onShowSession: () => void;
  /**
   * Whether the settings panel is open. `App` owns it, so it can make the
   * device content behind the panel `inert` while it is.
   */
  settingsOpen: boolean;
  onSettingsOpenChange: (open: boolean) => void;
  /** Replaces the real window controls; tests pass fakes. */
  windowApi?: WindowControls;
  /** Replaces the real log calls; tests pass fakes. */
  logApi?: LogControls;
}

/**
 * Connects the top bar to the window and the preferences store, and the
 * settings panel to the preferences and the session. The open state of the
 * panel is `App`'s (it is also what makes the device inert): Escape and the
 * panel's Close key close it and put focus back on the settings button; "Log
 * out" closes it without, so the gate that appears takes focus. While the panel
 * is open Escape is its own: nothing under it hears the key.
 *
 * The Window size key shows the multiple the window has (`useTextMetrics().scale`,
 * which is `innerWidth / 200`), never the stored choice, because a smaller
 * monitor can force less than was chosen. The sizes on offer come from the
 * backend (the one source of truth) and are asked for when the panel opens,
 * when the art scale changes while it is open and after each choice. A press
 * sends the next one through the preferences; when they cannot be read, or
 * there is nothing to choose, the key is `aria-disabled`.
 *
 * The "Spotify Client ID" row changes nothing by itself. While connected, or
 * with a record on, the panel stays and a line says what to do first. Otherwise
 * the panel closes on the session screen: on the connection under way, or on the
 * box to change the ID. It never plays, logs out or opens a browser.
 *
 * "Open log folder" says nothing when it works. A failure shows a line until
 * the next press or until the panel closes.
 */
export function TopBarContainer({
  preferences,
  auth,
  setup,
  recordOn,
  onShowSession,
  settingsOpen,
  onSettingsOpenChange,
  windowApi = defaultWindowApi,
  logApi = defaultLogApi,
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
  const [logFolderFailed, setLogFolderFailed] = useState(false);
  /** Counts the presses of the log key and the closings, so only the latest press can report. */
  const logAttempt = useRef(0);
  /** What the Client ID row was pressed about, when it could only say why not. */
  const [refused, setRefused] = useState<ClientIdRow | null>(null);
  const row = clientIdRow(session.kind, recordOn);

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

  // Closing the panel, however it closes, forgets both lines, a failure still on its way included.
  useEffect(() => {
    if (!settingsOpen) return;
    return () => {
      logAttempt.current += 1;
      setLogFolderFailed(false);
      setRefused(null);
    };
  }, [settingsOpen]);

  useEffect(() => {
    if (!settingsOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      // Settings is the top layer: on `window`, in the capture phase, this runs before every other Escape
      // listener and stops the event there. A repeat is swallowed too, though it closes nothing.
      event.preventDefault();
      event.stopImmediatePropagation();
      if (!isEscapePress(event)) return;
      onSettingsOpenChange(false);
      settingsButton.current?.focus();
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [settingsOpen, onSettingsOpenChange]);

  // A line that no longer applies goes, and does not come back by itself.
  if (refused !== null && refused !== row) setRefused(null);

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
          onClientId={() => {
            if (row === "connected" || row === "record") return setRefused(row);
            onSettingsOpenChange(false);
            if (row === "change") setup.openChange();
            onShowSession();
          }}
          clientIdLine={refused === "connected" || refused === "record" ? SETTINGS_LINE[refused] : null}
          logFolderFailed={logFolderFailed}
          onOpenLogFolder={() => {
            const attempt = ++logAttempt.current;
            setLogFolderFailed(false);
            void logApi.openFolder().catch(() => {
              if (attempt === logAttempt.current) setLogFolderFailed(true);
            });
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
