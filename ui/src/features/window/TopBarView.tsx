import type { Ref } from "react";

import "./topBar.css";

export interface TopBarViewProps {
  /** Whether the window is kept above other windows. */
  pinned: boolean;
  /** Whether the settings panel is open. */
  settingsOpen: boolean;
  onToggleSettings(): void;
  onTogglePin(): void;
  onMinimize(): void;
  onClose(): void;
  /** Lets the container return focus to the settings button. */
  settingsButtonRef?: Ref<HTMLButtonElement>;
}

/**
 * The top bar: the wordmark and, in order, the settings button, the
 * always-on-top toggle, minimize and close. The bar is the only drag region;
 * the buttons are not, so they stay clickable. The glyphs are neutral CSS
 * stand-ins until the approved sprite sheets can replace them.
 */
export function TopBarView({
  pinned,
  settingsOpen,
  onToggleSettings,
  onTogglePin,
  onMinimize,
  onClose,
  settingsButtonRef,
}: TopBarViewProps) {
  return (
    <header className="top-bar" data-tauri-drag-region>
      <span className="top-bar__wordmark">elepé</span>
      <button
        ref={settingsButtonRef}
        type="button"
        className="top-bar__button top-bar__button--settings"
        aria-label="Settings"
        aria-expanded={settingsOpen}
        onClick={onToggleSettings}
      />
      <button
        type="button"
        className="top-bar__button top-bar__button--pin"
        aria-label="Always on top"
        aria-pressed={pinned}
        onClick={onTogglePin}
      />
      <button
        type="button"
        className="top-bar__button top-bar__button--minimize"
        aria-label="Minimize"
        onClick={onMinimize}
      />
      <button
        type="button"
        className="top-bar__button top-bar__button--close"
        aria-label="Close"
        onClick={onClose}
      />
    </header>
  );
}
