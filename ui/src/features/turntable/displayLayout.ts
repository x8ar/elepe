import type { TextMetrics } from "../window/textMetrics";
import { layers, textAreas } from "./scene/layout";

/** The air between the display and its text, above the first row and below the last, in art pixels (`layout.json`). */
export const DISPLAY_AIR = 4;

/** The progress bar's height when the two lines leave room for it, in art pixels. */
export const PROGRESS_HEIGHT = 4;

/** The least height the progress bar keeps, however little the lines leave. */
const PROGRESS_MIN = 2;

/**
 * What the text has of the display, in art pixels: the width of the `layout.json`
 * text areas (171, a column clear of the frame glints) and the height between the
 * air above the first row and the air below the last.
 */
export function displayInner(): { w: number; h: number } {
  return { w: textAreas.title.w, h: layers.display.h - 2 * DISPLAY_AIR };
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

export interface DisplayPlacement {
  /** The text column's left edge, from the display's left edge. */
  x: number;
  /** The text column's width. */
  w: number;
  /** The top of row 1, row 2 and the progress bar, from the display's top edge. */
  title: number;
  line: number;
  progress: number;
}

/**
 * Where the rows sit, from the top of the display: each at the `layout.json`
 * area of its own (`title` y 24, `line` y 38, `progress` y 51), and never above
 * the end of the row over it. At 3x a line is as tall as its area, so the rows
 * are exactly on the areas; at 2x and 4x a line is taller, so the row under it
 * starts where it ends instead of on top of it. The rows have no offsets of
 * their own (G3 F8).
 */
export function displayPlacement(m: TextMetrics): DisplayPlacement {
  const rows = displayRows(m);
  const top = layers.display.y;
  const title = textAreas.title.y - top;
  const line = Math.max(textAreas.line.y - top, title + rows.title);
  const progress = Math.max(textAreas.progress.y - top, line + rows.line);
  return { x: textAreas.title.x - layers.display.x, w: textAreas.title.w, title, line, progress };
}
