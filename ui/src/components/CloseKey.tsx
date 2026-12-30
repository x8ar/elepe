import { PixelButton } from "./PixelButton";

export interface CloseKeyProps {
  onClick: () => void;
  /**
   * The accessible name, when it needs to say more than the word shown: the settings panel's is
   * "Close settings", because the window's own Close key is on screen with it. It starts with the word.
   */
  name?: string;
  /** Something that must end first is under way: the key stays in place and does nothing. */
  disabled?: boolean;
}

/**
 * The Close key of a panel (G3 F23): the same word on every panel, the last key of the panel and the
 * end of its tab order, but for Spotify's logo on a sleeve. The panel puts it where its rows leave room, at the bottom.
 */
export function CloseKey({ onClick, name, disabled = false }: CloseKeyProps) {
  return (
    <PixelButton
      className="close-key"
      aria-label={name}
      aria-disabled={disabled || undefined}
      onClick={disabled ? undefined : onClick}
    >
      Close
    </PixelButton>
  );
}
