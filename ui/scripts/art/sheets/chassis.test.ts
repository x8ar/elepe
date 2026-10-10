// @vitest-environment node
import { describe, expect, it } from "vitest";

import { INK, MIST, SAGE, SHADE, findOrphans, getPixel } from "../draw.mjs";
import { readLayout } from "../layout.mjs";
import { findViolations, loadPalette } from "../palette.mjs";
import { pixelHash } from "../png.mjs";
import chassis from "./chassis.mjs";

const layout = readLayout();
const palette = loadPalette();
const canvas = chassis.draw(layout);
const at = (x: number, y: number) => getPixel(canvas, x, y);
const CLEAR = 255;

describe("chassis sheet", () => {
  it("is one frame of the base size", () => {
    expect(chassis.frame(layout)).toEqual({ w: 200, h: 300 });
    expect(chassis.count).toBe(1);
    const image = chassis.generate(layout, palette);
    expect([image.width, image.height]).toEqual([200, 300]);
  });

  it("is reproducible: the same layout gives the same pixels (pinned SHA-256)", () => {
    const hash = pixelHash(chassis.generate(layout, palette));
    expect(pixelHash(chassis.generate(layout, palette))).toBe(hash);
    expect(hash).toBe("71f41168733e7346dd926bd429c37cf5f25f234c062371ea3434104a683eff53");
  });

  it("uses only the four tones and full transparency", () => {
    expect(findViolations(chassis.generate(layout, palette), palette)).toEqual([]);
  });

  it("cuts the body corners in one pixel diagonal steps and fills the rest", () => {
    expect([at(0, 0), at(3, 0), at(0, 3), at(199, 299), at(196, 299)]).toEqual([
      CLEAR,
      CLEAR,
      CLEAR,
      CLEAR,
      CLEAR,
    ]);
    expect([at(4, 0), at(0, 4), at(195, 299), at(199, 295)]).toEqual([INK, INK, INK, INK]);
    expect(at(180, 130)).toBe(SAGE);
  });

  it("lights the top left of the body and shades the bottom right", () => {
    expect([at(100, 1), at(1, 150), at(198, 150), at(100, 298)]).toEqual([
      MIST,
      MIST,
      SHADE,
      SHADE,
    ]);
  });

  it("has no stray pixel: only the strobe dots are isolated", () => {
    expect(findOrphans(canvas, INK)).toEqual([]);
    expect(findOrphans(canvas, SHADE)).toEqual([]);
    expect(findOrphans(canvas, SAGE)).toEqual([]);
    const dots = findOrphans(canvas, MIST);
    expect(dots).toHaveLength(60);
    for (const [x, y] of dots) {
      const distance = Math.hypot(x! - 78, y! - 132);
      expect(distance).toBeGreaterThan(63);
      expect(distance).toBeLessThan(67);
    }
  });

  it("keeps the strobe dots symmetric under a quarter turn about the spindle", () => {
    const key = ([x, y]: number[]) => `${x},${y}`;
    const dots = findOrphans(canvas, MIST);
    const set = new Set(dots.map(key));
    for (const [x, y] of dots) {
      const [dx, dy] = [x! - 78, y! - 132];
      expect(set.has(key([78 - dy, 132 + dx]))).toBe(true);
    }
    expect(at(78, 67)).toBe(MIST);
  });

  it("sets the platter well: INK mat, a lit lip on the lower right, a rim band", () => {
    expect([at(78, 132), at(78, 64), at(78, 65), at(78, 199)]).toEqual([INK, INK, SHADE, SAGE]);
    expect(at(78, 64 + 4)).toBe(SHADE);
    expect(at(78, 70)).toBe(INK);
  });

  it("puts hard glints in the top left and bottom right of the display glass", () => {
    expect([at(12, 22), at(15, 22), at(16, 22), at(12, 25), at(13, 24), at(13, 25)]).toEqual([
      MIST,
      MIST,
      SHADE,
      MIST,
      MIST,
      SHADE,
    ]);
    expect([at(187, 57), at(184, 57), at(183, 57), at(187, 54), at(186, 55)]).toEqual([
      MIST,
      MIST,
      SHADE,
      MIST,
      MIST,
    ]);
    expect([at(187, 22), at(12, 57)]).toEqual([SHADE, SHADE]);
  });

  it("recesses the 90 by 90 sleeve bay, with the cover area left clear for the cover", () => {
    expect([at(100, 205), at(188, 250), at(152, 250), at(102, 207)]).toEqual([
      INK,
      MIST,
      SHADE,
      SHADE,
    ]);
  });

  it("sets caps in the key wells and a dark target light slot", () => {
    expect([at(10, 266), at(12, 266), at(13, 266), at(25, 266)]).toEqual([INK, SHADE, INK, SAGE]);
    expect([at(50, 266), at(76, 266), at(60, 266), at(86, 266)]).toEqual([INK, INK, SAGE, SAGE]);
    expect(at(159, 191)).toBe(INK);
  });

  it("builds the arm base: plate, ring, cap and pivot", () => {
    expect([at(169, 84), at(169, 64), at(169, 76), at(169, 79)]).toEqual([INK, INK, INK, SAGE]);
  });

  it("separates the top bar with a groove", () => {
    expect([at(100, 6), at(100, 16), at(100, 17)]).toEqual([SHADE, INK, MIST]);
  });

  it("takes every position from the layout: moving the display moves its glints", () => {
    const moved = structuredClone(layout);
    moved.layers.display.y += 1;
    const shifted = chassis.draw(moved);
    expect([getPixel(shifted, 12, 23), getPixel(shifted, 12, 22)]).toEqual([MIST, SHADE]);
  });
});
