import { useEffect, useRef, useState } from "react";

import { FitLine } from "../../components/FitLine";
import { CloseKey } from "../../components/CloseKey";
import { Panel } from "../../components/Panel";
import { PixelButton } from "../../components/PixelButton";
import { panelRects } from "../turntable/scene/layout";
import "./settings.css";

/** What the account line says when Spotify gave no name. */
export const ACCOUNT_FALLBACK = "Spotify account";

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
   * Whether a record is on the platter. With one, the panel keeps its own size above the fader; with none it covers the
   * whole shelf panel under it, down to the end of the body (R3-9). It is the platter's state, not a trip's, and it
   * may change while the panel is open: the panel is resized in place, so focus stays where it was.
   */
  recordOn: boolean;
  /**
   * The connected session, with the account name when there is one; `null`
   * when no session is connected, which leaves the panel with its toggles only.
   */
  session: { account: string | null } | null;
  onToggleAccessibleFont: () => void;
  onToggleCrt: () => void;
  /** Takes the next size on offer (the container decides which). */
  onCycleWindowSize: () => void;
  onLogOut: () => void;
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
 * the two display toggles, the window size key and, while a session is
 * connected, the account name and "Log out" (the one place the session block
 * lives). Presentational; rows are counted by `settingsRows`, so nothing
 * scrolls. Focus lands on the heading when the panel opens, and the last row is
 * a visible "Close" key at the bottom of the rect, so a pointer-only user can
 * close it. Its accessible name is "Close settings" (it contains the label)
 * because the window's own Close is on screen. Its rect depends on whether a record
 * is on the platter (`recordOn`): over the shelf it ends at row 295 with the mist
 * edges of a full-height panel, and the rows do not move, Close resting on the bottom.
 */
export function SettingsView({
  accessibleFont,
  crt,
  windowScale,
  windowSizeCanChange,
  recordOn,
  session,
  onToggleAccessibleFont,
  onToggleCrt,
  onCycleWindowSize,
  onLogOut,
  onClose,
}: SettingsViewProps) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);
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
      rect={recordOn ? panelRects.settings : panelRects.settingsOverShelf}
      id={SETTINGS_PANEL_ID}
      className={recordOn ? "settings" : "settings settings--over-shelf"}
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
      {session && (
        <>
          <p className="settings__account">
            <FitLine mode="always" text={session.account ?? ACCOUNT_FALLBACK} />
          </p>
          <PixelButton onClick={onLogOut}>Log out</PixelButton>
        </>
      )}
      <CloseKey name="Close settings" onClick={onClose} />
    </Panel>
  );
}
