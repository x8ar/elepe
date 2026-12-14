import { PANEL_INNER_HEIGHT } from "../history/historyPaging";
import { PANEL_INNER_WIDTH } from "../shelf/crateLayout";
import type { TextMetrics } from "../window/textMetrics";
import type { SideView } from "./turntableState";

/** The most rows of side keys shown at once; beyond them the sides are paged. */
export const MAX_SIDE_ROWS = 2;

/** A key's border and padding to the left and right of its label, in art pixels. */
const KEY_SIDE_CHROME = 6;

export interface SideKeyPages {
  /** The discs shown on each page, as disc numbers in order. */
  pages: number[][];
  /** The rows of side keys to reserve: those of the tallest page. */
  rows: number;
}

/**
 * Where the side keys go. A disc is a row of keys (more rows when it has more
 * sides than a row holds), the keys show the letter only, and a page holds as
 * many whole discs as fit two rows; a disc taller than that has a page to itself.
 */
export function sideKeyPages(sides: SideView[], m: TextMetrics): SideKeyPages {
  const keyWidth = Math.max(...sides.map((side) => m.width(side.label))) + KEY_SIDE_CHROME;
  const perRow = Math.max(1, Math.floor((PANEL_INNER_WIDTH + m.gap) / (keyWidth + m.gap)));
  const discs = new Map<number, number>();
  for (const side of sides) discs.set(side.disc, (discs.get(side.disc) ?? 0) + 1);

  const pages: number[][] = [];
  let page: number[] = [];
  let used = 0;
  let rows = 1;
  for (const [disc, count] of discs) {
    const need = Math.ceil(count / perRow);
    if (page.length > 0 && used + need > MAX_SIDE_ROWS) {
      pages.push(page);
      page = [];
      used = 0;
    }
    page.push(disc);
    used += need;
    rows = Math.max(rows, used);
  }
  if (page.length > 0) pages.push(page);
  return { pages, rows };
}

/**
 * The art pixels the tracks may take: the panel less the side keys (and their
 * pager row when the sides are paged), the track heading, the bottom region (a
 * line and a key, for the position and the keys or for a question and its keys)
 * and the gaps between them.
 */
export function trackCapacity(m: TextMetrics, sideRows: number, sidesPaged: boolean): number {
  const sides = sideRows * m.key + (sideRows - 1) * m.gap + (sidesPaged ? m.gap + m.key : 0);
  const bottom = m.line + m.gap + m.key;
  return PANEL_INNER_HEIGHT - sides - m.line - bottom - 3 * m.gap;
}

export interface SleeveBackLayout extends SideKeyPages {
  /** The rows of side keys reserved (the same as `rows`). */
  sideRows: number;
  /** Whether the sides need a pager of their own. */
  paged: boolean;
  /** The art pixels the tracks may take. */
  capacity: number;
}

/** The whole layout of the sleeve's back for one album at the given metrics. */
export function sleeveBackLayout(sides: SideView[], m: TextMetrics): SleeveBackLayout {
  const { pages, rows } = sideKeyPages(sides, m);
  const paged = pages.length > 1;
  return { pages, rows, sideRows: rows, paged, capacity: trackCapacity(m, rows, paged) };
}
