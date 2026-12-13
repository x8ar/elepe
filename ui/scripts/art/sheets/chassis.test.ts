// @vitest-environment node
import { describe, expect, it } from "vitest";

import { INK, MIST, SAGE, SHADE, findOrphans, getPixel } from "../draw.mjs";
import { readLayout } from "../layout.mjs";
import { findViolations, loadPalette } from "../palette.mjs";
import { pixelHash } from "../png.mjs";
import chassis from "./chassis.mjs";
import { SPEAKER_LOUD, SPEAKER_QUIET } from "./glyphs.mjs";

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
    expect(hash).toBe("375ed30818f2bf62973f6d743700b206536ba6b087f2c559b97c99881f825249");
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

  it("sets the cap of the start/stop key well, and nothing else is a key well any more", () => {
    expect([at(10, 266), at(12, 266), at(13, 266), at(25, 266)]).toEqual([INK, SHADE, INK, SAGE]);
    // The old 33 and 45 key wells are gone: the plate stands where they were, the rows around it are plain body.
    for (const [x, y] of [[50, 260], [60, 261], [60, 278], [69, 279], [76, 260], [86, 279], [95, 261]] as const) {
      expect([x, y, at(x, y)]).toEqual([x, y, SAGE]);
    }
  });

  it("moves the start/stop key well to the layout's y, leaving the old row plain body", () => {
    const { keyStartStop } = layout.layers;
    expect([keyStartStop.y]).toEqual([256]);
    expect([at(10, 256), at(10, 255), at(30, 283), at(30, 284)]).toEqual([INK, SAGE, INK, SAGE]);
    expect(at(25, 270)).toBe(SAGE);
  });

  describe("speed plate (G3 P3, glass and counter of R2-D4)", () => {
    const { speedPlate, keyStartStop, bay, display, targetLight } = layout.layers;
    const [x0, y0, x1, y1] = [speedPlate.x, speedPlate.y, speedPlate.x + speedPlate.w - 1, speedPlate.y + speedPlate.h - 1];
    /** The plate's glints, as offsets from the plate: rows of 3, 2 and 1, and rows of 1, 2 and 3. */
    const GLINTS: Array<[number, number]> = [
      [2, 2],
      [3, 2],
      [4, 2],
      [2, 3],
      [3, 3],
      [2, 4],
      [43, 11],
      [42, 12],
      [43, 12],
      [41, 13],
      [42, 13],
      [43, 13],
    ];
    const isGlint = (x: number, y: number) => GLINTS.some(([gx, gy]) => x === x0 + gx && y === y0 + gy);

    it("sits where the layout puts it: 1 px left of where it was, 5 px from the key and 5 from the bay", () => {
      expect([x0, y0, x1, y1]).toEqual([49, 262, 94, 277]);
      expect(speedPlate.x - (keyStartStop.x + keyStartStop.w)).toBe(5);
      expect(bay.x - (speedPlate.x + speedPlate.w)).toBe(5);
    });

    it("has the ink outline", () => {
      for (let x = x0; x <= x1; x++) expect([x, at(x, y0), at(x, y1)]).toEqual([x, INK, INK]);
      for (let y = y0; y <= y1; y++) expect([y, at(x0, y), at(x1, y)]).toEqual([y, INK, INK]);
    });

    it("has no digits and no slash: inside the outline it is shade, the lip and the glints only", () => {
      for (let y = y0 + 1; y < y1; y++) {
        for (let x = x0 + 1; x < x1; x++) {
          const lip = x === x1 - 1 || y === y1 - 1;
          const expected = lip ? SAGE : isGlint(x, y) ? MIST : SHADE;
          expect([x, y, at(x, y)]).toEqual([x, y, expected]);
        }
      }
    });

    it("has a sage lip on its bottom row and its right column inside the outline, the corner included", () => {
      for (let x = x0 + 1; x < x1; x++) expect([x, at(x, y1 - 1)]).toEqual([x, SAGE]);
      for (let y = y0 + 1; y < y1; y++) expect([y, at(x1 - 1, y)]).toEqual([y, SAGE]);
      // The top and left inner edges stay shade: the lip is below and to the right only.
      for (let x = x0 + 1; x < x1 - 1; x++) expect([x, at(x, y0 + 1)]).toEqual([x, SHADE]);
      for (let y = y0 + 1; y < y1 - 1; y++) expect([y, at(x0 + 1, y)]).toEqual([y, SHADE]);
    });

    it("changed only the plate's lip: the key well and the bay keep their mist lip, the display its sage one and the target light its shade one", () => {
      const { x: kx, y: ky, w: kw, h: kh } = keyStartStop;
      expect([at(kx + 10, ky + kh - 2), at(kx + kw - 2, ky + 10)]).toEqual([MIST, MIST]);
      expect([at(bay.x + 20, bay.y + bay.h - 2), at(bay.x + bay.w - 2, bay.y + 20)]).toEqual([MIST, MIST]);
      expect([at(display.x + 60, display.y + display.h - 2), at(display.x + display.w - 2, display.y + 10)]).toEqual([SAGE, SAGE]);
      expect([at(targetLight.x + 3, targetLight.y + targetLight.h - 2), at(targetLight.x + targetLight.w - 2, targetLight.y + 5)]).toEqual([SHADE, SHADE]);
    });

    it("has mist glints: rows of 3, 2 and 1 from (plate x + 2, y + 2) and rows of 1, 2 and 3 ending at (plate x + 43, y + 13)", () => {
      const mist: string[] = [];
      for (let y = y0 + 1; y < y1; y++) for (let x = x0 + 1; x < x1; x++) if (at(x, y) === MIST) mist.push(`${x - x0},${y - y0}`);
      expect(mist.sort()).toEqual(GLINTS.map(([x, y]) => `${x},${y}`).sort());
      expect(mist).toHaveLength(12);
    });

    it("lights nothing on glass rows 4 to 8, where the counter's text goes", () => {
      // The glass is the plate inside the outline: columns x + 1 to x + 43, rows y + 1 to y + 13.
      for (let row = 4; row <= 8; row++) {
        for (let x = x0 + 1; x <= x0 + 43; x++) expect([x, y0 + 1 + row, at(x, y0 + 1 + row)]).toEqual([x, y0 + 1 + row, SHADE]);
      }
    });

    it("is not a key: no keycap in it, and no ink inside the outline", () => {
      for (let y = y0 + 1; y < y1; y++) for (let x = x0 + 1; x < x1; x++) expect([x, y, at(x, y) === INK]).toEqual([x, y, false]);
    });

    it("takes its place from the layout: moving the plate moves its face", () => {
      const moved = structuredClone(layout);
      moved.layers.speedPlate.y += 1;
      const shifted = chassis.draw(moved);
      expect([getPixel(shifted, x0, y0), getPixel(shifted, x0, y0 + 1)]).toEqual([SAGE, INK]);
      // The glints and the lip move with it.
      expect([getPixel(shifted, x0 + 2, y0 + 3), getPixel(shifted, x1 - 1, y1)]).toEqual([MIST, SAGE]);
    });
  });

  describe("volume fader", () => {
    const { volume, volumeSlot } = layout.layers;
    const cols = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
    const row = (y: number, from: number, to: number) => cols(from, to).map((x) => at(x, y));
    const all = (tone: number, n: number) => Array(n).fill(tone);

    it("cuts a channel in ink on the slot, 63 by 3, framed by a shade rim", () => {
      expect([volumeSlot.x, volumeSlot.y, volumeSlot.w, volumeSlot.h]).toEqual([19, 244, 63, 3]);
      for (const y of [244, 245, 246]) expect(row(y, 19, 81), `row ${y}`).toEqual(all(INK, 63));
      // The rim is one pixel round the channel: x 18 and 82, y 243 and 247.
      expect(row(243, 18, 82)).toEqual(all(SHADE, 65));
      expect(row(247, 18, 82)).toEqual(all(SHADE, 65));
      expect([at(18, 244), at(18, 245), at(18, 246), at(82, 244), at(82, 245), at(82, 246)]).toEqual(all(SHADE, 6));
      expect([at(17, 245), at(83, 245), at(50, 242)]).toEqual([SAGE, SAGE, SAGE]);
    });

    it("lights a one pixel mist lip under the rim, as long as the rim", () => {
      expect(row(248, 18, 82)).toEqual(all(MIST, 65));
      expect([at(17, 248), at(83, 248), at(50, 249)]).toEqual([SAGE, SAGE, SAGE]);
    });

    it("draws 11 ink ticks at x = 19 + round(6.2 i), 3 px tall at 0, 5 and 10 and 2 px otherwise, bottom row y 241", () => {
      const xs = Array.from({ length: 11 }, (_, i) => 19 + Math.round(6.2 * i));
      expect(xs).toEqual([19, 25, 31, 38, 44, 50, 56, 62, 69, 75, 81]);
      xs.forEach((x, i) => {
        const tall = i === 0 || i === 5 || i === 10;
        expect([i, at(x, 241), at(x, 240), at(x, 239), at(x, 238)]).toEqual([i, INK, INK, tall ? INK : SAGE, SAGE]);
        expect([i, at(x - 1, 240), at(x + 1, 240)]).toEqual([i, SAGE, SAGE]);
      });
      // Nothing else in the rows above the rim: 3 * 3 + 8 * 2 ink pixels, the rest body.
      let ink = 0;
      for (let y = 238; y <= 242; y++) for (const x of cols(11, 95)) if (at(x, y) === INK && y <= 241) ink++;
      expect(ink).toBe(25);
      expect(row(242, 19, 85)).toEqual(all(SAGE, 67));
    });

    it("puts the quiet speaker at the left edge and the loud one right-aligned, rows y 242 to 248", () => {
      for (const [rows, x0] of [[SPEAKER_QUIET, 10], [SPEAKER_LOUD, 87]] as const) {
        rows.forEach((bits: string, dy: number) => {
          [...bits].forEach((cell, dx) => {
            expect([x0 + dx, 242 + dy, at(x0 + dx, 242 + dy)]).toEqual([x0 + dx, 242 + dy, cell === "#" ? INK : SAGE]);
          });
        });
      }
      expect(volume.x + volume.w).toBe(87 + 9);
    });

    it("keeps the cap's travel clear: the body between the glyphs and the rim is plain", () => {
      expect([at(14, 245), at(15, 245), at(16, 245), at(17, 245), at(83, 245), at(84, 245), at(85, 245), at(86, 245)]).toEqual(all(SAGE, 8));
      // Top row of the block, and the rows under the lip, are plain too.
      expect(row(238, 10, 95)).toEqual(all(SAGE, 86));
      expect(row(239, 10, 95).filter((tone) => tone !== SAGE).length).toBe(3);
      expect(row(250, 10, 95)).toEqual(all(SAGE, 86));
    });

    it("takes its place from the layout: moving the slot moves the channel, rim, lip and glyphs", () => {
      const moved = structuredClone(layout);
      moved.layers.volumeSlot.y += 1;
      moved.layers.volume.y += 1;
      const shifted = chassis.draw(moved);
      expect([getPixel(shifted, 50, 245), getPixel(shifted, 50, 248), getPixel(shifted, 50, 249)]).toEqual([INK, SHADE, MIST]);
      expect(getPixel(shifted, 10 + 3, 243)).toBe(INK);
    });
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
