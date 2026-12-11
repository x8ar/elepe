import { textMetrics, type Face } from "../window/textMetrics";
import { crateLayout, sleeveCapacity } from "./crateLayout";

const SCALES = [2, 3, 4];
const FACES: Face[] = ["pixel", "accessible"];

describe("crateLayout", () => {
  it.each([
    [2, "pixel", 104],
    [3, "pixel", 124],
    [4, "pixel", 104],
    [2, "accessible", 100],
    [3, "accessible", 120],
    [4, "accessible", 100],
  ] as const)("C is %s x, %s face: %s art pixels", (scale, face, cover) => {
    expect(crateLayout(textMetrics(scale, face)).cover).toBe(cover);
  });

  it("the rows sum to at most 176, the panel's inner height, at every scale and face", () => {
    for (const scale of SCALES) {
      for (const face of FACES) {
        const m = textMetrics(scale, face);
        const { cover } = crateLayout(m);
        // announce, cover, two key rows, status line and the four gaps between them
        expect(2 * m.line + 2 * m.key + 4 * m.gap + cover).toBeLessThanOrEqual(176);
        expect(cover).toBeLessThanOrEqual(172);
      }
    }
  });

  it("takes nothing off the panel for a session block: it lives in the settings panel", () => {
    // the whole inner height goes to the five rows and the cover
    expect(crateLayout.length).toBe(1);
    expect(sleeveCapacity.length).toBe(1);
  });
});

describe("sleeveCapacity", () => {
  it("is what is left of the panel for the sides and tracks under the title, artists and three key rows", () => {
    const m = textMetrics(2, "pixel");

    // 176 less title, artists, pager row and two key rows, and the four gaps
    expect(sleeveCapacity(m)).toBe(176 - 2 * 14 - 3 * 18 - 4 * 2);
  });
});
