import { PANEL_INNER_HEIGHT } from "../history/historyPaging";
import { layers, panelRects, type Rect } from "../turntable/scene/layout";
import { PANEL_EDGE, type TextMetrics } from "../window/textMetrics";

/** The width of the panel's inner box, in art pixels (`shelf` less border and padding). */
export const PANEL_INNER_WIDTH = layers.shelf.w - 2 * PANEL_EDGE;

/** The cover button's border, in art pixels: what the picture is inset by. */
const COVER_BORDER = 1;

/** `C = 146 - 4L`: the cover's side, which every scale keeps (R3-7). It is its own formula, not what is left of the panel. */
const COVER_BASE = 146;

/** How far each sleeve behind the cover goes up and in per side: the nearer one 3 px, the farther one 6 px. */
export const BEHIND_STEP = 3;

/** The rows a sleeve behind the cover holds: its outline, its top edge and its face. It sits mostly under the cover. */
const BEHIND_HEIGHT = 8;

/** The rows above the cover that the sleeves behind show: the farthest one's offset. */
const PEEK = 2 * BEHIND_STEP;

/** The ledge under the cover: 4 rows high (the outline, a `mist` row, a `sage` row and the outline) and 10 px wider per side. */
export const LEDGE_HEIGHT = 4;
export const LEDGE_OVERHANG = 10;

/** The gap between the two key boxes: 6 px show between their outlines, and each key's outline is 1 px outside it. */
export const KEY_GAP = 8;

/** A key's own outline outside its box, above the first row and under the second. */
const KEY_OUTLINE = 1;

/** The gap between the counter and the line of the title with the artists (R3-9, variant A). */
const COUNTER_GAP = 3;

/** The air the status line keeps over and under it in the lowest space: the lowest space is at least L + 3 (a pixel each side, and one to spare). */
const STATUS_AIR = 3;

/** From the ledge to the outline of the first key row (R3-9, "a bit closer to the shelf"; it was 16). */
const LEDGE_TO_KEYS = 8;

/**
 * From the second line to the top of the farthest sleeve (R3-9). It reads as equal to the 8 px under the ledge, which is
 * what the maintainer asked for: a letter ends a pixel or two over the bottom of its line.
 */
const LINES_TO_SLEEVES = 7;

/** The space over the counter. */
const TOP_SPACE = 13;

export interface CrateLayout {
  /** The side of the square cover button, in art pixels. */
  cover: number;
  /** The cover button, on the device. */
  button: Rect;
  /** The cover's picture: the button less its 1 px border on each side. */
  picture: Rect;
  /** The four spaces, top to bottom: over the counter, over the cover, under the ledge, under the keys (R3-9). */
  spaces: [number, number, number, number];
  /** The top of each of the two lines over the cover, in order: the counter, and the title with the artists. */
  linesY: [number, number];
  /** The two sleeves behind the cover, the nearer first (R3-7). Their number on show is up to the view. */
  behind: [Rect, Rect];
  /** The ledge, whose top row is the one right under the cover button and the lip a flip clips at. */
  ledge: Rect;
  /** The top of each key row (the key's box, not its outline). */
  keyRowsY: [number, number];
  /** The top of the status line, centred in the lowest space. */
  statusY: number;
}

/**
 * Every rect of the crate, in art pixels on the device, top to bottom: the counter, the title with the artists, the
 * sleeves behind and the cover, the ledge, two rows of keys and the status line (R3-7, R3-9). The panel's face is 229 px
 * high, between its borders. The cover is `146 - 4L` whatever the face is (90 / 110 / 90 at 2x / 3x / 4x in the pixel
 * face, 86 / 106 / 86 in the accessible one). The two lines are L high with a gap of 3. What is left of the 229 px
 * after them, the cover with its 6 px of sleeves behind and its ledge, the two key rows (each box with its 1 px outline,
 * and a gap of 8 between), the 7 px over the sleeves and the 8 px from the ledge to the first row is `r`. The space over
 * the counter is 13 and the lowest one has the rest, at least L + 3, so the status line always fits it with a pixel over
 * and under. Pure arithmetic over the text metrics, never a measurement of the DOM. Nothing sits above the crate: the session block is in the settings panel.
 */
export function crateLayout(m: TextMetrics): CrateLayout {
  const panel = panelRects.shelf;
  const face = { x: panel.x + 1, y: panel.y + 1, h: panel.h - 2 };
  const cover = Math.max(0, Math.min(PANEL_INNER_WIDTH, COVER_BASE - 4 * m.line));
  const keys = 2 * m.key + KEY_GAP + 2 * KEY_OUTLINE;
  const lines = 2 * m.line + COUNTER_GAP;
  const free = Math.max(0, face.h - lines - (PEEK + cover + LEDGE_HEIGHT) - keys - LINES_TO_SLEEVES - LEDGE_TO_KEYS);
  const lowestSpace = Math.max(free - TOP_SPACE, m.line + STATUS_AIR);
  const spaces: CrateLayout["spaces"] = [Math.max(0, free - lowestSpace), LINES_TO_SLEEVES, LEDGE_TO_KEYS, lowestSpace];

  const counterY = face.y + spaces[0];
  const titleY = counterY + m.line + COUNTER_GAP;
  const buttonY = titleY + m.line + spaces[1] + PEEK;
  const x = panel.x + PANEL_EDGE + (PANEL_INNER_WIDTH - cover) / 2;
  const button: Rect = { x, y: buttonY, w: cover, h: cover };
  const ledge: Rect = { x: x - LEDGE_OVERHANG, y: buttonY + cover, w: cover + 2 * LEDGE_OVERHANG, h: LEDGE_HEIGHT };
  const keyRow1 = ledge.y + LEDGE_HEIGHT + LEDGE_TO_KEYS + KEY_OUTLINE;
  const keyRow2 = keyRow1 + m.key + KEY_GAP;
  const lowest = keyRow2 + m.key + KEY_OUTLINE;
  const behind = [1, 2].map((n) => ({
    x: x + n * BEHIND_STEP,
    y: buttonY - n * BEHIND_STEP,
    w: cover - 2 * n * BEHIND_STEP,
    h: BEHIND_HEIGHT,
  })) as CrateLayout["behind"];

  return {
    cover,
    button,
    picture: {
      x: button.x + COVER_BORDER,
      y: button.y + COVER_BORDER,
      w: button.w - 2 * COVER_BORDER,
      h: button.h - 2 * COVER_BORDER,
    },
    spaces,
    linesY: [counterY, titleY],
    behind,
    ledge,
    keyRowsY: [keyRow1, keyRow2],
    statusY: lowest + Math.floor((spaces[3] - m.line) / 2),
  };
}

/**
 * Where the crate's cover is, in art pixels: its PICTURE, which is the cover button's box less its 1 px `ink` border on
 * each side (R3-5). The load's moving cover starts here and the eject's comes back to it: its box is this rect on the
 * first and last ticks, and from R5-9 it carries the crate cover's 1 px `ink` border inside that box (it had none in
 * R5-8). Pure
 * arithmetic over the metrics and the shelf panel, never a measurement of the DOM (jsdom has none; the live check
 * compares the pixels).
 */
export function crateCoverRect(m: TextMetrics): Rect {
  return crateLayout(m).picture;
}

/** The air an open sleeve keeps, in art pixels, in each of the four places of R5-2 (see `shelf.css`). */
export const SLEEVE_AIR = 2;

/**
 * The art pixels a sleeve's sides and tracks may take: the panel less the title, the artists, the pager row and the one
 * key row, the four gaps between them (the fourth is the one between the page and its pager row) and the two air rows
 * under the page, between the pager row and the key row and between the key row and the bottom (R5-2, R5-4). At 2x
 * pixel: 223 - 2 * 14 - 2 * 18 - 4 * 2 - 2 * 2 = 147. The air under a side heading and above a later heading on a page
 * is not here: the paging counts it (`SLEEVE_AIR`, on the heading and as the group gap).
 */
export function sleeveCapacity(m: TextMetrics): number {
  return PANEL_INNER_HEIGHT - 2 * m.line - 2 * m.key - 4 * m.gap - 2 * SLEEVE_AIR;
}
