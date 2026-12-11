import { textMetrics } from "../features/window/textMetrics";
import { paginate } from "./paging";

const rows = { heading: 10, row: 5 };
const group = (key: string, count: number) => ({
  key,
  items: Array.from({ length: count }, (_, i) => `${key}${i + 1}`),
});
/** A page as `key:items` text, to read the expected pages at a glance. */
const shape = (pages: ReturnType<typeof paginate<string>>) =>
  pages.map((page) => page.map((g) => `${g.key}:${g.items.join(",")}`));

describe("paginate", () => {
  it("fills pages to capacity", () => {
    // A heading (10) and four rows (20) make 30: the fifth row opens a new page.
    const pages = paginate([group("a", 10)], 30, rows);

    expect(pages.map((page) => page[0]!.items.length)).toEqual([4, 4, 2]);
  });

  it("keeps every entry once, in order", () => {
    const pages = paginate([group("a", 7), group("b", 5)], 40, rows);

    const flat = pages.flatMap((page) => page.flatMap((g) => g.items));
    expect(flat).toEqual([...group("a", 7).items, ...group("b", 5).items]);
  });

  it("opens a page with the heading of the group its first entry belongs to, repeated across pages", () => {
    const pages = paginate([group("a", 3), group("b", 3)], 40, rows);

    // a: 10 + 15 = 25, b: heading 10 and one row make 40; the second b entry opens page 2.
    expect(shape(pages)).toEqual([["a:a1,a2,a3", "b:b1"], ["b:b2,b3"]]);
    const long = paginate([group("a", 10)], 30, rows);
    expect(long.every((page) => page.length === 1 && page[0]!.key === "a")).toBe(true);
  });

  it("never ends a page with a heading", () => {
    // After a's three entries 25 of 35 are used: b's heading (10) would fill the page with no row.
    const pages = paginate([group("a", 3), group("b", 3)], 35, rows);

    expect(shape(pages)).toEqual([["a:a1,a2,a3"], ["b:b1,b2,b3"]]);
  });

  it("puts one entry on a page when the capacity is tiny, however small", () => {
    for (const capacity of [0, 1, 14]) {
      const pages = paginate([group("a", 2), group("b", 2)], capacity, rows);

      expect(shape(pages), `capacity ${capacity}`).toEqual([["a:a1"], ["a:a2"], ["b:b1"], ["b:b2"]]);
    }
  });

  it("leaves an empty group out and gives an empty list no page", () => {
    expect(shape(paginate([group("a", 0), group("b", 2)], 40, rows))).toEqual([["b:b1,b2"]]);
    expect(paginate([], 40, rows)).toEqual([]);
    expect(paginate([group("a", 0)], 40, rows)).toEqual([]);
  });

  it("does not change the groups it is given", () => {
    const groups = [group("a", 6)];

    paginate(groups, 30, rows);

    expect(groups).toEqual([group("a", 6)]);
  });

  it("holds six entries per page at 2x pixel and eleven at 3x for the history capacity", () => {
    // capacity = 176 - K - L - K - 3G: the Back key, the heading and the pager row.
    const capacityAt = (scale: number) => {
      const m = textMetrics(scale, "pixel");
      return { capacity: 176 - m.key - m.line - m.key - 3 * m.gap, rows: { heading: m.line, row: m.entry } };
    };
    const entries = [group("heard", 40)];

    const two = capacityAt(2);
    const three = capacityAt(3);

    expect(two.capacity).toBe(120);
    expect(three.capacity).toBe(135);
    expect(paginate(entries, two.capacity, two.rows)[0]![0]!.items).toHaveLength(6);
    expect(paginate(entries, three.capacity, three.rows)[0]![0]!.items).toHaveLength(11);
  });
});
