import { textMetrics, type Face } from "../window/textMetrics";
import { sideKeyPages, sleeveBackLayout, trackCapacity } from "./sleeveBackLayout";
import type { SideView } from "./turntableState";

const side = (label: string, disc: number): SideView => ({
  label,
  disc,
  blank: false,
  duration_ms: 600_000,
  tracks: [{ title: `${label} one`, duration_ms: 300_000 }],
});

/** Sides A, B, C ... two to a disc, as on a record box. */
const box = (count: number): SideView[] =>
  Array.from({ length: count }, (_, n) => side(String.fromCharCode(65 + n), Math.floor(n / 2) + 1));

describe("sideKeyPages", () => {
  it("shows every side when they fit two rows: one row for one disc, a row per disc", () => {
    const m = textMetrics(2, "pixel");

    expect(sideKeyPages(box(2), m).pages).toEqual([[1]]);
    expect(sideKeyPages(box(4), m).pages).toEqual([[1, 2]]);
  });

  it("pages the discs beyond two rows, two discs to a page", () => {
    const { pages, rows } = sideKeyPages(box(12), textMetrics(2, "pixel"));

    expect(pages).toEqual([
      [1, 2],
      [3, 4],
      [5, 6],
    ]);
    expect(rows).toBe(2);
  });

  it("reserves the rows of the tallest page, so the tracks never move between pages", () => {
    expect(sideKeyPages(box(6), textMetrics(2, "pixel")).rows).toBe(2);
    expect(sideKeyPages(box(2), textMetrics(2, "pixel")).rows).toBe(1);
  });

  it("breaks a disc with more sides than a row holds over more rows", () => {
    const crowded = Array.from({ length: 30 }, (_, n) => side(`S${n}`, 1));
    const { pages, rows } = sideKeyPages(crowded, textMetrics(2, "pixel"));

    expect(pages).toEqual([[1]]);
    expect(rows).toBeGreaterThan(2);
  });
});

describe("trackCapacity", () => {
  it("holds six tracks at 2x pixel and eleven at 3x with one row of side keys", () => {
    for (const [scale, tracks] of [
      [2, 6],
      [3, 11],
    ] as const) {
      const m = textMetrics(scale, "pixel");
      expect(Math.floor(trackCapacity(m, 1, false) / m.entry)).toBe(tracks);
    }
  });

  it("gives up a gap and a key row to the sides pager, and a row for each extra row of side keys", () => {
    const m = textMetrics(2, "pixel");
    const one = trackCapacity(m, 1, false);

    expect(trackCapacity(m, 2, false)).toBe(one - m.gap - m.key);
    expect(trackCapacity(m, 1, true)).toBe(one - m.gap - m.key);
  });
});

describe("sleeveBackLayout", () => {
  it("the rows sum to at most 176 at every scale and face", () => {
    for (const scale of [2, 3, 4]) {
      for (const face of ["pixel", "accessible"] as Face[]) {
        const m = textMetrics(scale, face);
        for (const count of [2, 4, 12]) {
          const { sideRows, paged, capacity } = sleeveBackLayout(box(count), m);
          const sides = sideRows * m.key + (sideRows - 1) * m.gap + (paged ? m.gap + m.key : 0);
          const used =
            sides + m.gap + m.line + m.gap + capacity + m.gap + (m.line + m.gap + m.key);
          expect(used).toBeLessThanOrEqual(176);
        }
      }
    }
  });
});
