import { textMetrics, type Face } from "../window/textMetrics";
import { DISPLAY_AIR, displayInner, displayPlacement, displayRows, PROGRESS_HEIGHT } from "./displayLayout";
import { layers, textAreas } from "./scene/layout";

const SCALES = [2, 3, 4];
const FACES: Face[] = ["pixel", "accessible"];

describe("displayInner", () => {
  it("is the text areas' width and the display's height less the air above and below: 171 x 32", () => {
    expect(DISPLAY_AIR).toBe(4);
    expect(displayInner()).toEqual({ w: textAreas.title.w, h: layers.display.h - 8 });
    expect(displayInner()).toEqual({ w: 171, h: 32 });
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

describe("displayPlacement", () => {
  /** The art y of each row on the device, from the display's top. */
  const rowsAt = (scale: number, face: Face) => {
    const at = displayPlacement(textMetrics(scale, face));
    return [at.title, at.line, at.progress].map((y) => layers.display.y + y);
  };

  it("the display rows sit at y 24, 38 and 51, the layout.json areas, at 3x in both faces", () => {
    expect([textAreas.title.y, textAreas.line.y, textAreas.progress.y]).toEqual([24, 38, 51]);
    expect(rowsAt(3, "pixel")).toEqual([24, 38, 51]);
    expect(rowsAt(3, "accessible")).toEqual([24, 38, 51]);
  });

  it("at 2x and 4x a line is taller than its area, so a row starts where the one above ends and no lower", () => {
    expect(rowsAt(2, "pixel")).toEqual([24, 38, 52]);
    expect(rowsAt(4, "pixel")).toEqual([24, 38, 52]);
    expect(rowsAt(2, "accessible")).toEqual([24, 39, 54]);
    expect(rowsAt(4, "accessible")).toEqual([24, 39, 54]);
  });

  it.each(SCALES.flatMap((scale) => FACES.map((face) => [scale, face] as const)))(
    "never overlaps a row with the one above and ends inside the display at %ix %s",
    (scale, face) => {
      const m = textMetrics(scale, face);
      const at = displayPlacement(m);
      const rows = displayRows(m);

      expect(at.line).toBeGreaterThanOrEqual(at.title + rows.title);
      expect(at.progress).toBeGreaterThanOrEqual(at.line + rows.line);
      expect(at.progress + rows.progress).toBeLessThanOrEqual(layers.display.h - DISPLAY_AIR);
      expect(at.title).toBeGreaterThanOrEqual(textAreas.title.y - layers.display.y);
    },
  );

  it("takes its column from the text areas: x 15 and 171 wide, 1 art px clear of the frame glints", () => {
    const at = displayPlacement(textMetrics(3, "pixel"));

    expect([at.x, at.w]).toEqual([textAreas.title.x - layers.display.x, textAreas.title.w]);
    expect([at.x, at.w]).toEqual([5, 171]);
    expect([textAreas.line.x, textAreas.progress.x]).toEqual([textAreas.title.x, textAreas.title.x]);
  });
});
