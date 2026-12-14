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
    expect(hash).toBe("aeefab61c37b62f7742745938ffe17334737bd71556737a0e4d4c12bf25792d8");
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

  it("has no stray pixel in any tone, the strobe dots included", () => {
    for (const tone of [INK, SHADE, SAGE, MIST]) expect(findOrphans(canvas, tone)).toEqual([]);
  });

  describe("strobe dots", () => {
    const spindle = { x: 78, y: 132 };
    /** The MIST pixels on the platter rim, grouped into 4-connected dots. */
    const dots = () => {
      const rim = new Set<string>();
      for (let y = 0; y < 300; y++) {
        for (let x = 0; x < 200; x++) {
          const distance = Math.hypot(x - spindle.x, y - spindle.y);
          if (at(x, y) === MIST && distance > 62 && distance < 68) rim.add(`${x},${y}`);
        }
      }
      const groups: number[][][] = [];
      for (const start of rim) {
        if (!rim.has(start)) continue;
        const group: number[][] = [];
        const todo = [start];
        rim.delete(start);
        while (todo.length > 0) {
          const [x, y] = todo.pop()!.split(",").map(Number) as [number, number];
          group.push([x, y]);
          for (const next of [`${x + 1},${y}`, `${x - 1},${y}`, `${x},${y + 1}`, `${x},${y - 1}`]) {
            if (rim.delete(next)) todo.push(next);
          }
        }
        groups.push(group);
      }
      return groups;
    };

    it("are 36 dots of exactly 2 by 2 pixels, fewer and wider apart than before", () => {
      const found = dots();
      expect(found).toHaveLength(36);
      for (const group of found) {
        const xs = group.map(([x]) => x!);
        const ys = group.map(([, y]) => y!);
        expect(group).toHaveLength(4);
        expect([Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)]).toEqual([1, 1]);
      }
    });

    it("stay on the rim band, out of the record area", () => {
      for (const [x, y] of dots().flat()) {
        const distance = Math.hypot(x! - spindle.x, y! - spindle.y);
        expect(distance).toBeGreaterThan(63);
        expect(distance).toBeLessThan(67);
      }
    });

    it("are symmetric under a quarter turn and under a mirror about the spindle", () => {
      const key = ([x, y]: number[]) => `${x},${y}`;
      const pixels = dots().flat();
      expect(pixels).toHaveLength(144);
      const set = new Set(pixels.map(key));
      for (const [x, y] of pixels) {
        const [dx, dy] = [x! - spindle.x, y! - spindle.y];
        expect(set.has(key([spindle.x - dy, spindle.y + dx]))).toBe(true);
        expect(set.has(key([spindle.x - dx, y!]))).toBe(true);
      }
    });

    it("are spaced at least 8 pixels apart", () => {
      const centres = dots().map((group) => [
        group.reduce((sum, [x]) => sum + x!, 0) / 4,
        group.reduce((sum, [, y]) => sum + y!, 0) / 4,
      ]);
      for (const [i, [x1, y1]] of centres.entries()) {
        for (const [x2, y2] of centres.slice(i + 1)) {
          expect(Math.hypot(x1! - x2!, y1! - y2!)).toBeGreaterThan(8);
        }
      }
    });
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

  it("sets caps in the key wells", () => {
    expect([at(10, 266), at(12, 266), at(13, 266), at(25, 266)]).toEqual([INK, SHADE, INK, SAGE]);
    expect([at(50, 266), at(76, 266), at(60, 266), at(86, 266)]).toEqual([INK, INK, SAGE, SAGE]);
  });

  it("sets the target light well beside the headshell at rest, on the layout's rectangle", () => {
    const { x, y, w, h } = layout.layers.targetLight;
    expect([x, y, w, h]).toEqual([178, 178, 8, 12]);
    expect([at(x + 3, y + 5), at(x + 4, y + 6)]).toEqual([INK, INK]);
    // The old position, left of the rest headshell, is plain body again.
    expect([at(159, 191), at(156, 186), at(163, 197)]).toEqual([SAGE, SAGE, SAGE]);
  });

  it("leaves the arm base to the arm-base sheet: the layer is plain body, no plate, ring or cap", () => {
    const { x, y, w, h } = layout.layers.armBase;
    const tones = new Set<number>();
    for (let row = y; row < y + h; row++) for (let col = x; col < x + w; col++) tones.add(at(col, row));
    expect([...tones]).toEqual([SAGE]);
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
