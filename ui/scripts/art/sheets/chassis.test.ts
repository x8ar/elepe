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
    expect(hash).toBe("68e972a4b40aae345e31613de80496e8532ef0484b116e5c3a57f866f5efbef9");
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
    expect([at(12, 19), at(15, 19), at(16, 19), at(12, 22), at(13, 21), at(13, 22)]).toEqual([
      MIST,
      MIST,
      SHADE,
      MIST,
      MIST,
      SHADE,
    ]);
    expect([at(187, 54), at(184, 54), at(183, 54), at(187, 51), at(186, 52)]).toEqual([
      MIST,
      MIST,
      SHADE,
      MIST,
      MIST,
    ]);
    expect([at(187, 19), at(12, 54)]).toEqual([SHADE, SHADE]);
  });

  it("recesses the sleeve bay, with the cover area left clear for the cover", () => {
    expect([at(114, 210), at(188, 248), at(152, 248), at(116, 212)]).toEqual([
      INK,
      MIST,
      SHADE,
      SHADE,
    ]);
  });

  it("sets caps in the key wells and a dark target light slot", () => {
    expect([at(10, 258), at(12, 258), at(14, 258), at(30, 258)]).toEqual([INK, SHADE, INK, SAGE]);
    expect([at(56, 261), at(82, 261)]).toEqual([INK, INK]);
    expect(at(159, 191)).toBe(INK);
  });

  it("builds the arm base: plate, ring, cap and pivot", () => {
    expect([at(169, 84), at(169, 64), at(169, 76), at(169, 79)]).toEqual([INK, INK, INK, SAGE]);
  });

  it("separates the top bar with a groove", () => {
    expect([at(100, 6), at(100, 13), at(100, 14)]).toEqual([SHADE, INK, MIST]);
  });

  it("takes every position from the layout: moving the display moves its glints", () => {
    const moved = structuredClone(layout);
    moved.layers.display.y += 1;
    const shifted = chassis.draw(moved);
    expect([getPixel(shifted, 12, 20), getPixel(shifted, 12, 19)]).toEqual([MIST, SHADE]);
  });
});
