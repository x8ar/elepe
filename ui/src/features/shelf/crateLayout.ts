import { PANEL_INNER_HEIGHT } from "../history/historyPaging";
import { layers } from "../turntable/scene/layout";
import { PANEL_EDGE, type TextMetrics } from "../window/textMetrics";

/** The width of the panel's inner box, in art pixels (`sleeveBack` less border and padding). */
export const PANEL_INNER_WIDTH = layers.sleeveBack.w - 2 * PANEL_EDGE;

export interface CrateLayout {
  /** The side of the square cover, in art pixels. */
  cover: number;
}

/**
 * The rows of the crate, top to bottom: the announce line, the cover, two key
 * rows and the status line, with a gap between each. The cover is what is left
 * of the panel, at most as wide as the panel: `C = 146 - 4L` (90 / 110 / 90
 * art pixels at 2x / 3x / 4x in the pixel face, 86 / 106 / 86 in the
 * accessible one). Pure arithmetic over the text metrics, never a measurement.
 * Nothing sits above the crate: the session block is in the settings panel.
 */
export function crateLayout(m: TextMetrics): CrateLayout {
  const rows = 2 * m.line + 2 * m.key + 4 * m.gap;
  return { cover: Math.max(0, Math.min(PANEL_INNER_WIDTH, PANEL_INNER_HEIGHT - rows)) };
}

/**
 * The art pixels a sleeve's sides and tracks may take: the panel less the
 * title, the artists, the pager row and the two key rows, and the five gaps
 * between them (the fifth is the one between the page and its pager).
 */
export function sleeveCapacity(m: TextMetrics): number {
  return PANEL_INNER_HEIGHT - 2 * m.line - 3 * m.key - 5 * m.gap;
}
