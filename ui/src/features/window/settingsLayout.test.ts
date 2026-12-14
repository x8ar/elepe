import { layers } from "../turntable/scene/layout";
import { settingsInner, settingsRows } from "./settingsLayout";
import { textMetrics, type Face } from "./textMetrics";

const SCALES = [2, 3, 4];
const FACES: Face[] = ["pixel", "accessible"];

describe("settingsInner", () => {
  it("is the settings rect less the panel's border and padding", () => {
    // 4 art px (1 border and 3 padding) on each side of the 180 x 214 rect
    expect(settingsInner()).toEqual({ w: 172, h: 206 });
    expect(settingsInner().w).toBe(layers.settings.w - 8);
    expect(settingsInner().h).toBe(layers.settings.h - 8);
  });
});

describe("settingsRows", () => {
  it("is the heading, two toggles, the account line, Log out and Close, with a gap between each", () => {
    const m = textMetrics(2, "pixel");

    expect(settingsRows(m)).toBe(14 + 18 + 18 + 14 + 18 + 18 + 5 * 2);
    expect(settingsRows(textMetrics(3, "pixel"))).toBe(9 + 13 + 13 + 9 + 13 + 13 + 5 * 2);
  });

  it("without a session it is the heading, the two toggles and Close", () => {
    const m = textMetrics(2, "pixel");

    expect(settingsRows(m, false)).toBe(14 + 18 + 18 + 18 + 3 * 2);
  });

  it("fits the panel's inner height, Close included, at every scale and face, with room to add settings", () => {
    for (const scale of SCALES) {
      for (const face of FACES) {
        const m = textMetrics(scale, face);
        for (const session of [true, false]) {
          const rows = settingsRows(m, session);

          expect(rows, `${scale}x ${face} session ${session}`).toBeLessThanOrEqual(settingsInner().h);
          // Close is one more key than before: the rows hold at least a heading, two toggles and Close
          expect(rows).toBeGreaterThanOrEqual(m.line + 3 * m.key + 3 * m.gap);
        }
      }
    }
  });
});
