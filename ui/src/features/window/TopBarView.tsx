import type { Ref } from "react";

import { placed } from "../../components/placed";
import { BarWord } from "../update/BarWord";
import type { UpdateKeyKind } from "../update/updateKey";
import { BAR_WORDS } from "../update/updateTexts";
import { layers } from "../turntable/scene/layout";
import "./topBar.css";

export interface TopBarViewProps {
  /** Whether the window is kept above other windows. */
  pinned: boolean;
  /** Whether the settings panel is open. */
  settingsOpen: boolean;
  /** The id of the panel while it is open (`aria-controls`). */
  settingsControls?: string;
  onToggleSettings(): void;
  onTogglePin(): void;
  onMinimize(): void;
  onClose(): void;
  /** Lets the container return focus to the settings button. */
  settingsButtonRef?: Ref<HTMLButtonElement>;
  /** The key at the left of the settings button, while there is a new version or news to tell. */
  update?: {
    kind: UpdateKeyKind;
    /** Whether its page is open, and the id of the page. */
    open: boolean;
    controls?: string;
    /** Whether its word stands beside it. */
    word: boolean;
    onPress(): void;
  };
  /** Lets the container return focus to the update key. */
  updateButtonRef?: Ref<HTMLButtonElement>;
}

/**
 * The top bar: the wordmark and, in order, the settings button, the
 * always-on-top toggle, minimize and close. The bar is the only drag region;
 * the buttons are not, so they stay clickable. The buttons are drawn from the
 * approved `titlebar` sprites by `topBar.css`. The update key comes and goes at
 * the left of them; the word beside it says the same, so it is hidden from
 * assistive technology, and a click on it is one on the key.
 */
export function TopBarView({
  pinned,
  settingsOpen,
  settingsControls,
  onToggleSettings,
  onTogglePin,
  onMinimize,
  onClose,
  settingsButtonRef,
  update,
  updateButtonRef,
}: TopBarViewProps) {
  return (
    <header className="top-bar placed" style={placed(layers.topBar)} data-tauri-drag-region>
      <span className="top-bar__wordmark">elepé</span>
      {update?.word && <BarWord kind={update.kind} onPress={update.onPress} />}
      {update && (
        <button
          ref={updateButtonRef}
          type="button"
          className={`top-bar__button top-bar__button--${update.kind}`}
          aria-label={BAR_WORDS[update.kind]}
          aria-expanded={update.open}
          aria-controls={update.controls}
          onClick={update.onPress}
        />
      )}
      <button
        ref={settingsButtonRef}
        type="button"
        className="top-bar__button top-bar__button--settings"
        aria-label="Settings"
        aria-expanded={settingsOpen}
        aria-controls={settingsControls}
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
