import { PANEL_INNER_WIDTH } from "../shelf/crateLayout";
import { KEY_SIDE_CHROME, type TextMetrics } from "../window/textMetrics";
import { sleeveCard } from "./scene/layout";
import type { SideView } from "./turntableState";

/** The card's 1 px border, its 3 px band, 3 px of air under the band and 3 px of padding below. */
const CARD_CHROME = 2 + 3 + 3 + 3;

/** The height of the card's inner box, in art pixels: 157 on the 168-high card. */
export const CARD_INNER_HEIGHT = sleeveCard.h - CARD_CHROME;

/** The label disc in the header, in art pixels, and the gap under the header. */
export const LABEL_DISC = 28;
export const HEADER_HEIGHT = LABEL_DISC + 2;

/**
 * The bottom region, reserved at 2L + 2G + K: two lines and a key row, for the
 * page position and the paging keys with Close, or for the question (two
 * static rows) and Cancel and Confirm (R5-12), so asking never moves the list.
 */
export const bottomRegion = (m: TextMetrics): number => 2 * m.line + 2 * m.gap + m.key;

/**
 * The width of every side key, in whole art pixels: the widest letter and the key's border and
 * padding, rounded up. The letters have advances of their own, so left to the text each key (and
 * each group of keys) would be a different fraction of an art pixel wide and the row would look
 * crooked; with one whole width the keys and the groups are equal (G3 F15). The letters A to D are
 * always counted, so a two-side album keeps the key width of a four-side one.
 */
export function sideKeyWidth(sides: SideView[], m: TextMetrics): number {
  const letters = ["A", "B", "C", "D", ...sides.map((side) => side.label)];
  return Math.ceil(Math.max(...letters.map((letter) => m.width(letter)))) + KEY_SIDE_CHROME;
}

/** The most rows of side keys shown at once (one when two leave no room for a track); beyond them the sides are paged. */
export const MAX_SIDE_ROWS = 2;

export interface SideKeyPages {
  /** The discs shown on each page, as disc numbers in order. */
  pages: number[][];
  /** The rows of side keys to reserve: those of the tallest page. */
  rows: number;
}

/** A disc's keys, in one row when they fit one, or over `rows` rows. */
interface DiscKeys {
  disc: number;
  /** The width of the disc's keys side by side. */
  width: number;
  rows: number;
}

/** The air between two discs on one row: twice the gap, so the grouping reads. */
const discGap = (m: TextMetrics): number => 2 * m.gap;

/**
 * Lays the discs out in rows `width` wide: a disc joins the row while its keys
 * fit, a disc with more sides than a row holds takes rows of its own. Each
 * entry is a block of discs that share rows (one row, or a crowded disc's rows).
 */
function flow(discs: DiscKeys[], width: number, m: TextMetrics): { discs: number[]; rows: number }[] {
  const blocks: { discs: number[]; rows: number; used: number }[] = [];
  for (const entry of discs) {
    const last = blocks.at(-1);
    if (entry.rows === 1 && last && last.rows === 1 && last.used + discGap(m) + entry.width <= width) {
      last.discs.push(entry.disc);
      last.used += discGap(m) + entry.width;
    } else {
      blocks.push({ discs: [entry.disc], rows: entry.rows, used: entry.rows === 1 ? entry.width : width });
    }
  }
  return blocks;
}

/**
 * Where the side keys go. The keys show the letter only and the discs flow in
 * rows (a disc is a group of keys, kept on one row when it fits). Up to two
 * rows show at once; beyond that the sides are paged, a row of discs to a page,
 * with the paging keys in that same row (`pagerKeyWidth` on each side of it),
 * so paging never costs a row of its own. A disc taller than a row has a page
 * to itself.
 */
export function sideKeyPages(sides: SideView[], m: TextMetrics): SideKeyPages {
  const keyWidth = sideKeyWidth(sides, m);
  const perRow = Math.max(1, Math.floor((PANEL_INNER_WIDTH + m.gap) / (keyWidth + m.gap)));
  const counts = new Map<number, number>();
  for (const side of sides) counts.set(side.disc, (counts.get(side.disc) ?? 0) + 1);
  const discs = [...counts].map(([disc, count]) => ({
    disc,
    width: count * keyWidth + (count - 1) * m.gap,
    rows: Math.ceil(count / perRow),
  }));

  // Two rows are shown only while they leave room for a track entry (the accessible
  // face at 2x and 4x does not); otherwise the sides are paged one row at a time.
  const limit = trackCapacity(m, MAX_SIDE_ROWS) >= m.entry ? MAX_SIDE_ROWS : 1;
  const all = flow(discs, PANEL_INNER_WIDTH, m);
  const rows = all.reduce((sum, block) => sum + block.rows, 0);
  if (rows <= limit) return { pages: [all.flatMap((block) => block.discs)], rows };

  const pager = Math.max(m.width("<"), m.width(">")) + KEY_SIDE_CHROME;
  const blocks = flow(discs, PANEL_INNER_WIDTH - 2 * (pager + m.gap), m);
  return {
    pages: blocks.map((block) => block.discs),
    rows: Math.max(...blocks.map((block) => block.rows)),
  };
}

/**
 * The art pixels the tracks may take: the card's inner box less the header, the
 * side keys (their paging keys sit in the same row), the track heading, the
 * reserved bottom region and the gaps between them.
 */
export function trackCapacity(m: TextMetrics, sideRows: number): number {
  const sides = sideRows * m.key + (sideRows - 1) * m.gap;
  return CARD_INNER_HEIGHT - HEADER_HEIGHT - sides - m.line - bottomRegion(m) - 3 * m.gap;
}

export interface SleeveBackLayout extends SideKeyPages {
  /** The rows of side keys reserved (the same as `rows`). */
  sideRows: number;
  /** Whether the sides are paged, the paging keys joining the row of side keys. */
  paged: boolean;
  /** The art pixels the tracks may take. */
  capacity: number;
}

/** The whole layout of the sleeve's back for one album at the given metrics. */
export function sleeveBackLayout(sides: SideView[], m: TextMetrics): SleeveBackLayout {
  const { pages, rows } = sideKeyPages(sides, m);
  return { pages, rows, sideRows: rows, paged: pages.length > 1, capacity: trackCapacity(m, rows) };
}
