// @vitest-environment node
import { describe, expect, it } from "vitest";

import { INK, SAGE, SHADE, circlePoints, findOrphans, getPixel } from "../draw.mjs";
import { readLayout } from "../layout.mjs";
import { findViolations, loadPalette } from "../palette.mjs";
import { pixelHash } from "../png.mjs";
import record from "./record.mjs";

const layout = readLayout();
const palette = loadPalette();
const canvas = record.draw(layout);
const at = (x: number, y: number) => getPixel(canvas, x, y);
const CLEAR = 255;
const MIDDLE = 62;
const RINGS = [26, 29, 32, 35, 41, 44, 50, 53, 56];
const GAP_MARGINS = [36, 40, 45, 49];
const GAP_BANDS = [37, 38, 39, 46, 47, 48];

describe("record sheet", () => {
  it("is one frame as large as the record layer, anchored on its centre", () => {
    expect(record.frame(layout)).toEqual({ w: 125, h: 125 });
    expect(record.count).toBe(1);
    expect(record.anchor(layout)).toEqual({ x: MIDDLE, y: MIDDLE });
    const image = record.generate(layout, palette);
    expect([image.width, image.height]).toEqual([125, 125]);
  });

  it("is reproducible: the same layout gives the same pixels (pinned SHA-256)", () => {
    const hash = pixelHash(record.generate(layout, palette));
    expect(pixelHash(record.generate(layout, palette))).toBe(hash);
    expect(hash).toBe("a7c7a90ee311d014bafc76aaa2f545a96e7ab803465e9bd146254f150b084d92");
  });

  it("uses only the four tones and full transparency", () => {
    expect(findViolations(record.generate(layout, palette), palette)).toEqual([]);
  });

  it("is a round disc: transparent corners, opaque extremes", () => {
    expect([at(0, 0), at(124, 0), at(0, 124), at(124, 124)]).toEqual([CLEAR, CLEAR, CLEAR, CLEAR]);
    for (const [x, y] of [
      [MIDDLE, 0],
      [MIDDLE, 124],
      [0, MIDDLE],
      [124, MIDDLE],
    ] as const) {
      expect([x, y, at(x, y)]).not.toEqual([x, y, CLEAR]);
    }
  });

  it("leaves a transparent hole for the cover, as wide as the label layer", () => {
    expect([at(MIDDLE, MIDDLE), at(MIDDLE + 19, MIDDLE), at(MIDDLE, MIDDLE - 19)]).toEqual([
      CLEAR,
      CLEAR,
      CLEAR,
    ]);
    expect([at(MIDDLE + 20, MIDDLE), at(MIDDLE, MIDDLE + 20)]).not.toContain(CLEAR);
  });

  it("cuts groove rings every 3 pixels with a wider gap between tracks", () => {
    for (const r of RINGS) expect([r, at(MIDDLE + r, MIDDLE)]).toEqual([r, SHADE]);
    for (const r of GAP_MARGINS) expect([r, at(MIDDLE + r, MIDDLE)]).toEqual([r, INK]);
  });

  it("dithers each gap as a checkerboard of the Bayer pattern, anchored to the sheet", () => {
    for (const r of GAP_BANDS) {
      const expected = (2 * MIDDLE + r) % 2 === 0 ? SHADE : INK;
      expect([r, at(MIDDLE + r, MIDDLE)]).toEqual([r, expected]);
      expect([r, at(MIDDLE + r, MIDDLE + 1)]).toEqual([r, expected === SHADE ? INK : SHADE]);
    }
    expect([at(MIDDLE + 38, MIDDLE + 1), at(MIDDLE + 38, MIDDLE - 1)]).toEqual([INK, INK]);
  });

  it("draws each groove ring as a complete midpoint circle", () => {
    for (const r of [29, 44]) {
      for (const [dx, dy] of circlePoints(r)) expect(at(MIDDLE + dx, MIDDLE + dy)).toBe(SHADE);
    }
  });

  it("has no stray pixel in any tone", () => {
    expect(findOrphans(canvas, INK)).toEqual([]);
    expect(findOrphans(canvas, SHADE)).toEqual([]);
    expect(findOrphans(canvas, SAGE)).toEqual([]);
  });

  it("lights only the upper left of the rim", () => {
    const lit: number[][] = [];
    for (let y = 0; y < 125; y++) {
      for (let x = 0; x < 125; x++) if (at(x, y) === SAGE) lit.push([x, y]);
    }
    expect(lit.length).toBeGreaterThan(40);
    for (const [x, y] of lit) expect(x! + y!).toBeLessThan(2 * MIDDLE);
  });
});
