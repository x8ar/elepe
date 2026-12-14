// @vitest-environment node
import { describe, expect, it } from "vitest";

import { INK, SAGE, SHADE, findOrphans, getPixel } from "../draw.mjs";
import { readLayout } from "../layout.mjs";
import { findViolations, loadPalette } from "../palette.mjs";
import { pixelHash } from "../png.mjs";
import record, { drawDisc } from "./record.mjs";

const layout = readLayout();
const palette = loadPalette();
const canvas = record.draw(layout);
const at = (x: number, y: number) => getPixel(canvas, x, y);
const CLEAR = 255;
const MIDDLE = 62;
const SIZE = 125;
/** The two sheen wedges lie around this direction (degrees, y down) and its opposite. */
const SHEEN_AXIS = -40;
const SHEEN_HALF_ANGLE = 15;

/** Whether the offset (dx, dy) lies in one of the two opposite sheen wedges. */
const inWedge = (dx: number, dy: number) => {
  const angle = (Math.atan2(dy, dx) * 180) / Math.PI;
  const off = (a: number) => Math.abs(((angle - a + 540) % 360) - 180);
  return off(SHEEN_AXIS) <= SHEEN_HALF_ANGLE + 1 || off(SHEEN_AXIS + 180) <= SHEEN_HALF_ANGLE + 1;
};

/** Pixels of the disc body (inside the rim, outside the label hole) in a tone. */
const bodyPixels = (tone: number) => {
  const found: number[][] = [];
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const distance = Math.hypot(x - MIDDLE, y - MIDDLE);
      if (at(x, y) === tone && distance > 20 && distance < 60) found.push([x - MIDDLE, y - MIDDLE]);
    }
  }
  return found;
};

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
    expect(hash).toBe("9dc83e0db18f46514cb9b41894e6e8a64eea71018c8c2832876341e1806bb107");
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

  it("leaves a transparent hole for the label, as wide as the label layer", () => {
    expect([at(MIDDLE, MIDDLE), at(MIDDLE + 19, MIDDLE), at(MIDDLE, MIDDLE - 19)]).toEqual([
      CLEAR,
      CLEAR,
      CLEAR,
    ]);
    expect([at(MIDDLE + 20, MIDDLE), at(MIDDLE, MIDDLE + 20)]).not.toContain(CLEAR);
  });

  it("is a plain dark disc: no groove rings along an axis that misses the sheen", () => {
    for (const r of Array.from({ length: 36 }, (_, i) => 21 + i)) {
      expect([r, at(MIDDLE + r, MIDDLE)]).toEqual([r, INK]);
      expect([r, at(MIDDLE, MIDDLE + r)]).toEqual([r, INK]);
    }
  });

  it("draws no ring of its own, not even around the label hole", () => {
    expect([at(MIDDLE + 20, MIDDLE), at(MIDDLE + 21, MIDDLE), at(MIDDLE + 22, MIDDLE)]).toEqual([
      INK,
      INK,
      INK,
    ]);
  });

  it("has a sheen: dithered shade in two opposite wedges and nowhere else on the body", () => {
    const sheen = bodyPixels(SHADE);
    expect(sheen.length).toBeGreaterThan(150);
    for (const [dx, dy] of sheen) expect([dx, dy, inWedge(dx!, dy!)]).toEqual([dx, dy, true]);
    expect(sheen.some(([dx, dy]) => dx! > 0 && dy! < 0)).toBe(true);
    expect(sheen.some(([dx, dy]) => dx! < 0 && dy! > 0)).toBe(true);
  });

  it("keeps the sheen subtle: a checkerboard that covers well under a quarter of the body", () => {
    const sheen = bodyPixels(SHADE);
    const body = bodyPixels(INK).length + sheen.length;
    expect(sheen.length / body).toBeLessThan(0.1);
    for (const [dx, dy] of sheen) expect(Math.abs((dx! + dy!) % 2)).toBe(0);
  });

  it("turns the sheen into the same picture after half a turn", () => {
    for (const [dx, dy] of bodyPixels(SHADE)) {
      expect([dx, dy, at(MIDDLE - dx!, MIDDLE - dy!)]).toEqual([dx, dy, SHADE]);
    }
  });

  it("has no stray pixel in any tone", () => {
    expect(findOrphans(canvas, INK)).toEqual([]);
    expect(findOrphans(canvas, SHADE)).toEqual([]);
    expect(findOrphans(canvas, SAGE)).toEqual([]);
  });

  it("is the recipe of a function of the diameter: at 125, with the label layer's hole, it is the frame", () => {
    const disc = drawDisc(SIZE, 125, layout.layers.label.w);

    expect([disc.width, disc.height]).toEqual([SIZE, SIZE]);
    expect(Array.from(disc.px)).toEqual(Array.from(canvas.px));
  });

  it("draws a smaller disc centred in the same cell, an even one on the middle of two columns", () => {
    for (const [size, first] of [[85, 20], [82, 21]] as const) {
      const disc = drawDisc(SIZE, size, 27);
      const columns = new Set<number>();
      disc.px.forEach((v: number, i: number) => v !== CLEAR && columns.add(i % SIZE));
      expect([size, Math.min(...columns), Math.max(...columns)]).toEqual([size, first, first + size - 1]);
    }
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
