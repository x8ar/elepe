import { textMetrics, type Face } from "../window/textMetrics";
import { DISPLAY_AIR, displayInner, displayRows, PROGRESS_HEIGHT } from "./displayLayout";
import { layers } from "./scene/layout";

const SCALES = [2, 3, 4];
const FACES: Face[] = ["pixel", "accessible"];

describe("displayInner", () => {
  it("is the display rect less the air to its text areas on every side: 172 x 32", () => {
    expect(DISPLAY_AIR).toBe(4);
    expect(displayInner()).toEqual({ w: layers.display.w - 8, h: layers.display.h - 8 });
    expect(displayInner()).toEqual({ w: 172, h: 32 });
  });
});

describe("displayRows", () => {
  it("is two lines and the 4 art px progress bar where they fit: 14 + 14 + 4 at 2x pixel", () => {
    expect(PROGRESS_HEIGHT).toBe(4);
    expect(displayRows(textMetrics(2, "pixel"))).toEqual({ title: 14, line: 14, progress: 4, total: 32 });
    expect(displayRows(textMetrics(3, "pixel"))).toEqual({ title: 9, line: 9, progress: 4, total: 22 });
    expect(displayRows(textMetrics(3, "accessible"))).toEqual({ title: 10, line: 10, progress: 4, total: 24 });
  });

  it("thins the progress bar to what two accessible lines leave: 15 + 15 + 2 at 2x and 4x", () => {
    for (const scale of [2, 4]) {
      expect(displayRows(textMetrics(scale, "accessible"))).toEqual({
        title: 15,
        line: 15,
        progress: 2,
        total: 32,
      });
    }
  });

  it("fits the inner height at every scale from 2x to 4x and in both faces", () => {
    for (const scale of SCALES) {
      for (const face of FACES) {
        const rows = displayRows(textMetrics(scale, face));

        expect(rows.total, `${scale}x ${face}`).toBeLessThanOrEqual(displayInner().h);
        expect(rows.total).toBe(rows.title + rows.line + rows.progress);
        expect(rows.progress).toBeGreaterThanOrEqual(2);
      }
    }
  });

  it("keeps a bar of 2 art px at 1x, where two lines cannot fit and the display clips", () => {
    const rows = displayRows(textMetrics(1, "pixel"));

    expect(rows.progress).toBe(2);
    expect(rows.total).toBeGreaterThan(displayInner().h);
  });
});
