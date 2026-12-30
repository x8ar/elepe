import type { CSSProperties } from "react";

import logoBlack from "../assets/spotify/logo-black.svg";
import logoWhite from "../assets/spotify/logo-white.svg";
import { useTextMetrics } from "../features/window/TextMetricsContext";
import "./spotifyMark.css";

/** Width over height of the official files. */
export const MARK_RATIO = 823.46 / 225.25;

/**
 * How high the logo is, in device pixels: Spotify asks for at least 70 px of
 * width, and in whole art pixels it would have no air in the key row.
 */
export function markHeight(scale: number): number {
  if (scale <= 2) return 20;
  return scale <= 3 ? 24 : 7 * scale;
}

export interface SpotifyMarkProps {
  /** White on a dark panel, black on a light card: the only two colours Spotify allows here. */
  tone: "white" | "black";
  onClick: () => void;
}

/**
 * Spotify's full logo, printed at the right end of a key row, with no key around
 * it. It is the official file, never redrawn or recoloured, and it opens the
 * album on Spotify.
 */
export function SpotifyMark({ tone, onClick }: SpotifyMarkProps) {
  const { scale } = useTextMetrics();
  return (
    <button
      type="button"
      className="spotify-mark"
      aria-label="Open Spotify"
      style={{ "--mark-h": markHeight(scale) / scale, "--mark-ratio": MARK_RATIO } as CSSProperties}
      onClick={onClick}
    >
      <img src={tone === "white" ? logoWhite : logoBlack} alt="" draggable={false} />
    </button>
  );
}
