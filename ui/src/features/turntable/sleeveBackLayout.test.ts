import { textMetrics, type Face } from "../window/textMetrics";
import {
  bottomRegion,
  CARD_INNER_HEIGHT,
  HEADER_HEIGHT,
  sideKeyPages,
  sleeveBackLayout,
  trackCapacity,
} from "./sleeveBackLayout";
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
  it("shows every side on one page when the discs fit two rows: discs share a row while they fit", () => {
    const m = textMetrics(2, "pixel");

    expect(sideKeyPages(box(2), m)).toEqual({ pages: [[1]], rows: 1 });
    expect(sideKeyPages(box(4), m)).toEqual({ pages: [[1, 2]], rows: 1 });
    expect(sideKeyPages(box(12), m).rows).toBe(2);
  });

  it("pages the discs beyond two rows, a row of discs to a page with the paging keys in that row", () => {
    const { pages, rows } = sideKeyPages(box(24), textMetrics(2, "pixel"));

    expect(pages.length).toBeGreaterThan(1);
    expect(pages.flat()).toEqual(Array.from({ length: 12 }, (_, n) => n + 1));
    expect(rows).toBe(1);
  });

  it("shows one row at a time where two rows would leave no room for a track (accessible face at 2x and 4x)", () => {
    for (const scale of [2, 4]) {
      const m = textMetrics(scale, "accessible");
      const { pages, rows } = sideKeyPages(box(12), m);

      expect(pages.length).toBeGreaterThan(1);
      expect(rows).toBe(1);
      expect(trackCapacity(m, 1)).toBeGreaterThanOrEqual(m.entry);
    }
  });

  it("breaks a disc with more sides than a row holds over more rows", () => {
    const crowded = Array.from({ length: 30 }, (_, n) => side(`S${n}`, 1));
    const { pages, rows } = sideKeyPages(crowded, textMetrics(2, "pixel"));

    expect(pages).toEqual([[1]]);
    expect(rows).toBeGreaterThan(2);
  });

  it("gives a crowded disc a page to itself and reserves the rows of the tallest page", () => {
    const crowded = [...Array.from({ length: 30 }, (_, n) => side(`S${n}`, 1)), side("Z", 2)];
    const { pages, rows } = sideKeyPages(crowded, textMetrics(2, "pixel"));

    expect(pages).toEqual([[1], [2]]);
    expect(rows).toBeGreaterThan(2);
  });
});

describe("trackCapacity", () => {
  const perPage = (face: Face) =>
    [2, 3, 4].map((scale) => {
      const m = textMetrics(scale, face);
      return Math.floor(trackCapacity(m, 1) / m.entry);
    });

  it("the header and the reserved bottom region leave 2 / 5 / 2 tracks at 2x / 3x / 4x pixel, one row of side keys", () => {
    expect(perPage("pixel")).toEqual([2, 5, 2]);
  });

  it("and 2 / 4 / 2 in the accessible face", () => {
    expect(perPage("accessible")).toEqual([2, 4, 2]);
  });

  it("gives up a gap and a key row for each extra row of side keys", () => {
    const m = textMetrics(2, "pixel");

    expect(trackCapacity(m, 2)).toBe(trackCapacity(m, 1) - m.gap - m.key);
  });

  it("reserves the bottom at 2L + 2G + K and the header at the 28 px disc and a gap", () => {
    const m = textMetrics(3, "pixel");

    expect(bottomRegion(m)).toBe(2 * m.line + 2 * m.gap + m.key);
    expect(HEADER_HEIGHT).toBe(28 + 2);
    expect(CARD_INNER_HEIGHT).toBe(157);
  });
});

describe("sleeveBackLayout", () => {
  it("the rows sum to at most the card's inner box at every scale and face", () => {
    for (const scale of [2, 3, 4]) {
      for (const face of ["pixel", "accessible"] as Face[]) {
        const m = textMetrics(scale, face);
        for (const count of [2, 4, 12, 24]) {
          const { sideRows, capacity } = sleeveBackLayout(box(count), m);
          const sides = sideRows * m.key + (sideRows - 1) * m.gap;
          const used = HEADER_HEIGHT + sides + m.gap + m.line + m.gap + capacity + m.gap + bottomRegion(m);
          expect(used).toBeLessThanOrEqual(CARD_INNER_HEIGHT);
        }
      }
    }
  });
});
