import { useEffect, useRef, useState, type Ref } from "react";

import { ErrorText } from "../../components/ErrorText";
import { FitLine } from "../../components/FitLine";
import { CloseKey } from "../../components/CloseKey";
import { Panel } from "../../components/Panel";
import { PixelButton } from "../../components/PixelButton";
import { SETTINGS_ROW } from "../auth/setupTexts";
import { newVersion, SETTINGS_ROW as UPDATES_ROW } from "../update/updateTexts";
import { panelRects } from "../turntable/scene/layout";
import "./settings.css";

/** What the account line says when Spotify gave no name. */
export const ACCOUNT_FALLBACK = "Spotify account";

/** The names of the two groups under the display's own; the account names the first while a session is connected. */
const SPOTIFY_GROUP = "Spotify";
const APP_GROUP = "Elepé";

/** What the line says when the folder did not open. */
const LOG_FOLDER_FAILED = "Log folder did not open";

/** The id of the panel, so the settings button can name what it controls. */
export const SETTINGS_PANEL_ID = "settings-panel";

/** The id of the sentence that says what a press on the Window size key does. */
const WINDOW_SIZE_HELP_ID = "settings-window-size-help";

export interface SettingsViewProps {
  accessibleFont: boolean;
  crt: boolean;
  /** The multiple the window has (`innerWidth / 200`), which is not always the one chosen. */
  windowScale: number;
  /** Whether another size is on offer; when not, the Window size key is `aria-disabled`. */
  windowSizeCanChange: boolean;
  /**
   * The connected session, with the account name when there is one; `null`
   * when no session is connected, which leaves the panel with its toggles only.
   */
  session: { account: string | null } | null;
  onToggleAccessibleFont: () => void;
  onToggleCrt: () => void;
  /** Takes the next size on offer (the container decides which). */
  onCycleWindowSize: () => void;
  /** Opens the page of "Log out", which asks what to do with the shelf. */
  onLogOut: () => void;
  /** Lets the container return focus to the Log out row. */
  logOutRowRef?: Ref<HTMLButtonElement>;
  /** A press on the "Spotify Client ID" row (the container decides what it does). */
  onClientId: () => void;
  /** Why the Client ID cannot be changed now, or `null`. */
  clientIdLine: string | null;
  /** The version of this copy and the one on offer, if any; `null` until they are known. */
  updates: { installed: string; offered: string | null } | null;
  /** Opens the page about updates. */
  onUpdates: () => void;
  /** Lets the container return focus to the Updates row. */
  updatesRowRef?: Ref<HTMLButtonElement>;
  /** Whether the last press on "Open log folder" failed. */
  logFolderFailed: boolean;
  onOpenLogFolder: () => void;
  /** Closes the panel, as Escape does; the container hands focus back to the settings button. */
  onClose: () => void;
}

/** A key that holds a choice: its label, and the state in words as well as in its face. */
function Toggle({ label, on, onToggle }: { label: string; on: boolean; onToggle: () => void }) {
  return (
    <PixelButton className="settings__toggle" role="switch" aria-checked={on} onClick={onToggle}>
      {label}
      <span aria-hidden="true">{on ? "On" : "Off"}</span>
    </PixelButton>
  );
}

/**
 * The "Window size" key (R2-D9), built like the toggle rows (the same key, the
 * label on the left, the value on the right, the default key tone) but not a
 * switch: it has no on or off, so the multiple the window has is in its name
 * ("Window size 3x") and is not hidden from a screen reader. A press takes the
 * next size on offer. With nothing to choose it is `aria-disabled`, keeps focus
 * and does nothing, as the pager's end keys do.
 */
function WindowSizeKey({
  scale,
  canChange,
  onCycle,
}: {
  scale: number;
  canChange: boolean;
  onCycle: () => void;
}) {
  return (
    <PixelButton
      className="settings__toggle"
      aria-describedby={WINDOW_SIZE_HELP_ID}
      aria-disabled={canChange ? undefined : true}
      onClick={canChange ? onCycle : undefined}
    >
      Window size{" "}
      <span>{scale}x</span>
    </PixelButton>
  );
}

/**
 * The settings panel, over the display and the platter (the `settings` rect):
 * three groups with one same space between them, each under its name. The display:
 * two toggles and the window size key. Spotify, under the account name while a
 * session is connected: "Log out" (the one place the session block lives), which opens a page, and the
 * "Spotify Client ID" row, which never shows the ID. Elepé: the "Updates" row,
 * light and with the new version while one is on offer, and "Open log folder".
 * Under the groups one line says why the Client ID cannot be changed now or that
 * the log folder did not open; it is in the spare room above "Close", so nothing
 * moves when it shows. Presentational; rows are counted by `settingsRows`, so nothing
 * scrolls. Focus lands on the heading when the panel opens, and the last row is
 * a visible "Close" key at the bottom of the rect, so a pointer-only user can
 * close it. Its accessible name is "Close settings" (it contains the label)
 * because the window's own Close is on screen. It has one size, with or without a
 * record on the platter: down to row 295, over the fader and the keys, with the
 * mist edges of a full-height panel, Close resting on the bottom.
 */
export function SettingsView({
  accessibleFont,
  crt,
  windowScale,
  windowSizeCanChange,
  session,
  onToggleAccessibleFont,
  onToggleCrt,
  onCycleWindowSize,
  onLogOut,
  logOutRowRef,
  onClientId,
  clientIdLine,
  updates,
  onUpdates,
  updatesRowRef,
  logFolderFailed,
  onOpenLogFolder,
  onClose,
}: SettingsViewProps) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);
  // "Log out" leaves when the session is lost, also while nobody asked: focus that was on it goes to the heading.
  const connected = session !== null;
  useEffect(() => {
    const lost = document.activeElement === null || document.activeElement === document.body;
    if (!connected && lost) heading.current?.focus();
  }, [connected]);
  // A changed name on a focused button is not reliably spoken, so the size the
  // window really has is said once it has it. Nothing is said when the panel
  // opens: the status starts empty and only a later change fills it.
  const [seen, setSeen] = useState(windowScale);
  const [announcement, setAnnouncement] = useState("");
  if (seen !== windowScale) {
    setSeen(windowScale);
    setAnnouncement(`Window size ${windowScale}x`);
  }

  return (
    <Panel
      rect={panelRects.settings}
      id={SETTINGS_PANEL_ID}
      className="settings"
      role="region"
      aria-labelledby="settings-heading"
    >
      <h2 id="settings-heading" ref={heading} tabIndex={-1}>
        Settings
      </h2>
      <Toggle label="Accessible font" on={accessibleFont} onToggle={onToggleAccessibleFont} />
      <Toggle label="CRT effect" on={crt} onToggle={onToggleCrt} />
      <WindowSizeKey scale={windowScale} canChange={windowSizeCanChange} onCycle={onCycleWindowSize} />
      <p id={WINDOW_SIZE_HELP_ID} className="sr-only">
        Changes the window size to the next one that fits.
      </p>
      <p role="status" className="sr-only">
        {announcement}
      </p>
      <p className="settings__group">
        {session ? <FitLine mode="always" text={session.account ?? ACCOUNT_FALLBACK} /> : SPOTIFY_GROUP}
      </p>
      {session && (
        <PixelButton ref={logOutRowRef} onClick={onLogOut}>
          Log out
        </PixelButton>
      )}
      <PixelButton onClick={onClientId}>{SETTINGS_ROW}</PixelButton>
      <p className="settings__group">{APP_GROUP}</p>
      <PixelButton
        ref={updatesRowRef}
        className={updates?.offered ? "settings__toggle settings__toggle--new" : "settings__toggle"}
        onClick={onUpdates}
      >
        {UPDATES_ROW}{" "}
        <span>{updates?.offered ? newVersion(updates.offered) : updates?.installed}</span>
      </PixelButton>
      <PixelButton onClick={onOpenLogFolder}>Open log folder</PixelButton>
      <p role="status" className="settings__line">
        {logFolderFailed ? <ErrorText>{LOG_FOLDER_FAILED}</ErrorText> : clientIdLine}
      </p>
      <CloseKey name="Close settings" onClick={onClose} />
    </Panel>
  );
}
