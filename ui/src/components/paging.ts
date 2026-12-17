/** A run of entries under one heading. */
export interface PageGroup<T> {
  key: string;
  items: T[];
}

/** The heights, in art pixels, a group heading and an entry take in a page. */
export interface PageRows {
  heading: number;
  row: number;
  /**
   * What a group costs on top of its heading when it opens on a page that already holds another group (the air
   * above the heading). The first group of a page, and a group that goes on from the page before, pay none.
   * Defaults to 0, so a view without such air pages as it always did.
   */
  groupGap?: number;
}

/**
 * Fills pages greedily from the groups in order. A page opens with the heading
 * of the group its first entry belongs to (repeated when a group goes on to
 * another page), a heading never ends a page, and a page always holds at least
 * one entry, however small `capacity` is. A group with no entries has no
 * heading. The heights are the layout's, so a page size is arithmetic, never a
 * measurement of the DOM. A group that opens after another on the same page
 * also pays `rows.groupGap`.
 */
export function paginate<T>(
  groups: PageGroup<T>[],
  capacity: number,
  rows: PageRows,
): PageGroup<T>[][] {
  const pages: PageGroup<T>[][] = [];
  let page: PageGroup<T>[] = [];
  let used = 0;
  const groupGap = rows.groupGap ?? 0;

  for (const group of groups) {
    for (const item of group.items) {
      const opensGroup = page.at(-1)?.key !== group.key;
      const need = rows.row + (opensGroup ? rows.heading + (page.length > 0 ? groupGap : 0) : 0);
      if (page.length > 0 && used + need > capacity) {
        pages.push(page);
        page = [];
        used = 0;
      }
      let current = page.at(-1);
      if (current?.key !== group.key) {
        current = { key: group.key, items: [] };
        used += rows.heading + (page.length > 0 ? groupGap : 0);
        page.push(current);
      }
      current.items.push(item);
      used += rows.row;
    }
  }
  if (page.length > 0) pages.push(page);
  return pages;
}
