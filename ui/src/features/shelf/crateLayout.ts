import { PANEL_INNER_HEIGHT } from "../history/historyPaging";
import { layers, panelRects, type Rect } from "../turntable/scene/layout";
import { PANEL_EDGE, type TextMetrics } from "../window/textMetrics";

/** The width of the panel's inner box, in art pixels (`shelf` less border and padding). */
export const PANEL_INNER_WIDTH = layers.shelf.w - 2 * PANEL_EDGE;

/** The cover button's border, in art pixels: what the picture is inset by. */
const COVER_BORDER = 1;

/** `C = 146 - 4L`: the cover's side before the panel grew, which every scale keeps (R3-7). */
const COVER_BASE = 146;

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
  // The cover keeps the size it had when it was what was left of a 162 px panel: 146 less four lines. The panel is
  // 223 now (R3-7), so it must not grow with it, or it would fill the panel's width.
  return { cover: Math.max(0, Math.min(PANEL_INNER_WIDTH, COVER_BASE - 4 * m.line)) };
}

/**
 * Where the crate's cover is, in art pixels: its PICTURE, which is the cover
 * button's box (the square `crateLayout` sizes) less its 1 px `ink` border on
 * each side (R3-5). The load's moving cover starts here and the eject's comes
 * back to it, and its own 1 px `ink` ring sits outside it, on the button's own
 * border, so neither end of the trip has a step of 1 px in position or size (it
 * was the button's border box, 1 px larger on every side). The button is the
 * first thing under the announce line, so it sits one line and one gap under the
 * panel's inner top, and centred on the panel's inner width. Pure arithmetic
 * over the metrics and the shelf panel, never a measurement of the DOM (jsdom
 * has none; the live check compares the pixels).
 */
export function crateCoverRect(m: TextMetrics): Rect {
  const { cover } = crateLayout(m);
  const panel = panelRects.shelf;
  return {
    x: panel.x + PANEL_EDGE + (PANEL_INNER_WIDTH - cover) / 2 + COVER_BORDER,
    y: panel.y + PANEL_EDGE + m.line + m.gap + COVER_BORDER,
    w: cover - 2 * COVER_BORDER,
    h: cover - 2 * COVER_BORDER,
  };
}

/**
 * The art pixels a sleeve's sides and tracks may take: the panel less the
 * title, the artists, the pager row and the two key rows, and the five gaps
 * between them (the fifth is the one between the page and its pager).
 */
export function sleeveCapacity(m: TextMetrics): number {
  return PANEL_INNER_HEIGHT - 2 * m.line - 3 * m.key - 5 * m.gap;
}
