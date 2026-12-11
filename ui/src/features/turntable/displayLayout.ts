import type { TextMetrics } from "../window/textMetrics";
import { layers } from "./scene/layout";

/** The air between the display glass and its text, on every side, in art pixels (`layout.json`). */
export const DISPLAY_AIR = 4;

/** The progress bar's height when the two lines leave room for it, in art pixels. */
export const PROGRESS_HEIGHT = 4;

/** The least height the progress bar keeps, however little the lines leave. */
const PROGRESS_MIN = 2;

/** The inside of the display, in art pixels: its rect less the air round the text. */
export function displayInner(): { w: number; h: number } {
  return { w: layers.display.w - 2 * DISPLAY_AIR, h: layers.display.h - 2 * DISPLAY_AIR };
}

export interface DisplayRows {
  /** Row 1: what the display is about. */
  title: number;
  /** Row 2: what is going on. */
  line: number;
  /** The progress bar under the two rows. */
  progress: number;
  /** The three together. */
  total: number;
}

/**
 * The art pixels the display's rows take: two lines and the progress bar under
 * them. The bar is 4 art px where the lines leave that much, and what they
 * leave (2 at 2x and 4x in the accessible face) where they do not, never less
 * than 2. At 1x two lines cannot fit at all and the display clips. Pure
 * arithmetic over the text metrics, never a measurement.
 */
export function displayRows(m: TextMetrics): DisplayRows {
  const free = displayInner().h - 2 * m.line;
  const progress = Math.max(PROGRESS_MIN, Math.min(PROGRESS_HEIGHT, free));
  return { title: m.line, line: m.line, progress, total: 2 * m.line + progress };
}
