import { PANEL_INNER_HEIGHT } from "../history/historyPaging";
import { wrapLines, type TextMetrics } from "../window/textMetrics";
import { CONNECTED_BODY } from "../auth/AuthView";

/** The width of the panel's inner box, in art pixels (`sleeveBack` less border and padding). */
export const PANEL_INNER_WIDTH = 172;

/** The air under the connected block's heading, under its body, and between it and the shelf. */
const SESSION_AIR = { heading: 1, body: 2, after: 3 };

export interface CrateLayout {
  /** The side of the square cover, in art pixels. */
  cover: number;
}

/**
 * The rows of the crate, top to bottom: the announce line, the cover, two key
 * rows and the status line, with a gap between each. The cover is what is left
 * of the panel, at most as wide as the panel: `C = 160 - 4L` (104 / 124 / 104
 * art pixels at 2x / 3x / 4x in the pixel face, 100 / 120 / 100 in the
 * accessible one). Pure arithmetic over the text metrics, never a measurement.
 *
 * `sessionRows` is transitional: until task 5.49 moves the connected session
 * block into the settings panel it sits above the shelf and takes that many art
 * pixels of the panel. 5.49 deletes the parameter.
 */
export function crateLayout(m: TextMetrics, sessionRows = 0): CrateLayout {
  const rows = 2 * m.line + 2 * m.key + 4 * m.gap;
  return { cover: Math.max(0, Math.min(PANEL_INNER_WIDTH, PANEL_INNER_HEIGHT - sessionRows - rows)) };
}

/**
 * The art pixels the connected session block takes above the shelf: its heading,
 * its wrapped body, the Log out key and the air between them (transitional, see
 * `crateLayout`).
 */
export function sessionBlockRows(m: TextMetrics): number {
  const body = wrapLines(CONNECTED_BODY, PANEL_INNER_WIDTH, m) * m.line;
  return m.line + SESSION_AIR.heading + body + SESSION_AIR.body + m.key + SESSION_AIR.after;
}

/**
 * The art pixels a sleeve's sides and tracks may take: the panel less the
 * title, the artists, the pager row and the two key rows, and the four gaps
 * between them (and `sessionRows`, as for the crate).
 */
export function sleeveCapacity(m: TextMetrics, sessionRows = 0): number {
  return PANEL_INNER_HEIGHT - sessionRows - 2 * m.line - 3 * m.key - 4 * m.gap;
}
