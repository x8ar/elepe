import { layers } from "../turntable/scene/layout";
import { settingsInner, settingsRows } from "./settingsLayout";
import { textMetrics, type Face } from "./textMetrics";

const SCALES = [2, 3, 4];
const FACES: Face[] = ["pixel", "accessible"];

describe("settingsInner", () => {
  it("is the settings rect less the panel's border and padding", () => {
    // 4 art px (1 border and 3 padding) on each side of the 180 x 275 rect
    expect(settingsInner()).toEqual({ w: 172, h: 267 });
    expect(settingsInner().w).toBe(layers.settings.w - 8);
    expect(settingsInner().h).toBe(layers.settings.h - 8);
  });
});

describe("settingsRows", () => {
  it("is three groups, each its name and its keys, the two lines the line can take and Close", () => {
    const m = textMetrics(2, "pixel");

    expect(settingsRows(m)).toBe(14 + 3 * 18 + 14 + 2 * 18 + 14 + 2 * 18 + 2 * 14 + 18 + 11 * 2 + 2 * 4);
  });

  it.each([
    [2, "pixel", 244],
    [2, "accessible", 257],
    [3, "pixel", 179],
    [3, "accessible", 192],
    [4, "pixel", 244],
    [4, "accessible", 257],
  ] as const)("takes the height of the design at %ix in the %s face: %i", (scale, face, height) => {
    expect(settingsRows(textMetrics(scale, face))).toBe(height);
  });

  it("without a session it has no Log out", () => {
    const m = textMetrics(2, "pixel");

    expect(settingsRows(m, false)).toBe(14 + 3 * 18 + 14 + 18 + 14 + 2 * 18 + 2 * 14 + 18 + 10 * 2 + 2 * 4);
  });

  it("fits the panel's inner height, Close included, at every scale and face, with room to add settings", () => {
    for (const scale of SCALES) {
      for (const face of FACES) {
        const m = textMetrics(scale, face);
        for (const session of [true, false]) {
          const rows = settingsRows(m, session);

          expect(rows, `${scale}x ${face} session ${session}`).toBeLessThanOrEqual(settingsInner().h);
          // the rows hold at least a heading, three keys (two toggles and the size), the Client ID, Updates and log keys, their lines and Close
          expect(rows).toBeGreaterThanOrEqual(3 * m.line + 7 * m.key + 9 * m.gap);
        }
      }
    }
  });
});
