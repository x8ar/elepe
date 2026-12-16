import type { PageGroup } from "../../components/paging";
import { layers } from "../turntable/scene/layout";
import { PANEL_EDGE, type TextMetrics } from "../window/textMetrics";
import type { HeardAlbumEntry, PlayEntry, Problem } from "./historyState";

/**
 * The height of the panel's inner box, in art pixels (`shelf` less border and
 * padding): 223. It is the one box of the crate, the open sleeve, the history and
 * the gate (R3-7); the turntable's sleeve back keeps its own, `CARD_INNER_HEIGHT`.
 */
export const PANEL_INNER_HEIGHT = layers.shelf.h - 2 * PANEL_EDGE;

/** What a group holds: an entry, or the line that says the group is empty. */
export type HistoryRow =
  | { key: string; entry: HeardAlbumEntry | PlayEntry }
  | { key: string; note: string };

export const ALBUMS_GROUP = "albums";
export const PLAYS_GROUP = "plays";

/**
 * How many art pixels of the panel the entries and their headings may take:
 * the panel less the Back key, the heading and the pager row (a key tall) and
 * the three gaps between them. A problem line takes a line and a gap; when it
 * offers Try again, a key and a gap more.
 */
export function historyCapacity(metrics: TextMetrics, problem: Problem | null): number {
  const { line, key, gap } = metrics;
  let capacity = PANEL_INNER_HEIGHT - key - line - key - 3 * gap;
  if (problem) {
    capacity -= line + gap;
    if (problem.retryable) capacity -= key + gap;
  }
  return capacity;
}

/** The two groups the history lists; a group with nothing in it keeps a line that says so. */
export function historyGroups(
  albums: HeardAlbumEntry[],
  plays: PlayEntry[],
  empty: { albums: string; plays: string },
): PageGroup<HistoryRow>[] {
  const rows = (entries: (HeardAlbumEntry | PlayEntry)[], note: string, group: string) =>
    entries.length === 0
      ? [{ key: `${group}-empty`, note }]
      : entries.map((entry) => ({ key: entry.key, entry }));
  return [
    { key: ALBUMS_GROUP, items: rows(albums, empty.albums, ALBUMS_GROUP) },
    { key: PLAYS_GROUP, items: rows(plays, empty.plays, PLAYS_GROUP) },
  ];
}

/** Names the first row of a page, across groups, so a page can be found again after a relayout. */
export function firstRowKey(page: PageGroup<HistoryRow>[] | undefined): string | null {
  const group = page?.[0];
  const row = group?.items[0];
  return group && row ? `${group.key}/${row.key}` : null;
}

/** The index of the page that holds the row named `anchor`, or 0 when none does. */
export function pageHolding(pages: PageGroup<HistoryRow>[][], anchor: string | null): number {
  if (anchor === null) return 0;
  const found = pages.findIndex((page) =>
    page.some((group) => group.items.some((row) => `${group.key}/${row.key}` === anchor)),
  );
  return Math.max(0, found);
}
