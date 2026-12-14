import { textMetrics, type Face } from "../window/textMetrics";
import { crateLayout, sessionBlockRows, sleeveCapacity } from "./crateLayout";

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

  it("sessionRows reduces C while the session block is shown", () => {
    const m = textMetrics(2, "pixel");

    expect(crateLayout(m, 66).cover).toBe(104 - 66);
    expect(crateLayout(m, 66).cover).toBeLessThan(crateLayout(m).cover);
    // with it, the rows still sum to at most 176
    expect(66 + 2 * m.line + 2 * m.key + 4 * m.gap + crateLayout(m, 66).cover).toBeLessThanOrEqual(176);
  });

  it("never gives the cover a negative size", () => {
    expect(crateLayout(textMetrics(2, "pixel"), 500).cover).toBe(0);
  });
});

describe("sessionBlockRows", () => {
  it("is the heading, the wrapped body, the key and the gaps of the connected block", () => {
    // 2x: the body wraps to two lines; 3x: to one
    expect(sessionBlockRows(textMetrics(2, "pixel"))).toBe(14 + 1 + 2 * 14 + 2 + 18 + 3);
    expect(sessionBlockRows(textMetrics(3, "pixel"))).toBe(9 + 1 + 9 + 2 + 13 + 3);
  });
});

describe("sleeveCapacity", () => {
  it("is what is left of the panel for the sides and tracks under the title, artists and three key rows", () => {
    const m = textMetrics(2, "pixel");

    // 176 less title, artists, pager row and two key rows, and the four gaps
    expect(sleeveCapacity(m)).toBe(176 - 2 * 14 - 3 * 18 - 4 * 2);
    expect(sleeveCapacity(m, 66)).toBe(sleeveCapacity(m) - 66);
  });
});
