import { useEffect, useRef } from "react";

import { FitLine } from "../../components/FitLine";
import { Panel } from "../../components/Panel";
import { PixelButton } from "../../components/PixelButton";
import { panelRects } from "../turntable/scene/layout";
import "./settings.css";

/** What the account line says when Spotify gave no name. */
export const ACCOUNT_FALLBACK = "Spotify account";

/** The id of the panel, so the settings button can name what it controls. */
export const SETTINGS_PANEL_ID = "settings-panel";

export interface SettingsViewProps {
  accessibleFont: boolean;
  crt: boolean;
  /**
   * The connected session, with the account name when there is one; `null`
   * when no session is connected, which leaves the panel with its toggles only.
   */
  session: { account: string | null } | null;
  onToggleAccessibleFont: () => void;
  onToggleCrt: () => void;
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
 * The settings panel, over the display and the platter (the `settings` rect):
 * the two display toggles and, while a session is connected, the account name
 * and "Log out" (the one place the session block lives). Presentational; rows
 * are counted by `settingsRows`, so nothing scrolls. Focus lands on the heading
 * when the panel opens, and the last row is a visible "Close" key at the bottom
 * of the rect, so a pointer-only user can close it. Its accessible name is "Close
 * settings" (it contains the label) because the window's own Close is on screen.
 */
export function SettingsView({
  accessibleFont,
  crt,
  session,
  onToggleAccessibleFont,
  onToggleCrt,
  onLogOut,
  onClose,
}: SettingsViewProps) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);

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
      {session && (
        <>
          <p className="settings__account">
            <FitLine mode="always" text={session.account ?? ACCOUNT_FALLBACK} />
          </p>
          <PixelButton onClick={onLogOut}>Log out</PixelButton>
        </>
      )}
      <PixelButton className="settings__close" aria-label="Close settings" onClick={onClose}>
        Close
      </PixelButton>
    </Panel>
  );
}
