// @vitest-environment node
import { describe, expect, it } from "vitest";

import { findViolations, loadPalette } from "./palette.mjs";
import { boxDownscale, quantize } from "./quantize.mjs";

const palette = loadPalette();

/** An image from rows of RGBA pixels. */
const image = (rows: number[][][]) => ({
  width: rows[0]!.length,
  height: rows.length,
  data: Uint8Array.from(rows.flat(2)),
});

const gray = (v: number, a = 255) => [v, v, v, a];
const pixels = (img: { data: Uint8Array }) => Array.from(img.data);

describe("boxDownscale", () => {
  it("averages each block of source pixels", () => {
    const rows = [
      [gray(0), gray(100), gray(10), gray(30)],
      [gray(200), gray(100), gray(10), gray(30)],
    ];
    const small = boxDownscale(image(rows), 2, 1);
    expect([small.width, small.height]).toEqual([2, 1]);
    expect(pixels(small)).toEqual([100, 100, 100, 255, 20, 20, 20, 255]);
  });

  it("keeps the size when asked for it", () => {
    const same = image([[gray(7), gray(9)]]);
    expect(pixels(boxDownscale(same, 2, 1))).toEqual(pixels(same));
  });

  it("does not let transparent pixels darken the colour of the opaque ones", () => {
    const small = boxDownscale(image([[gray(200), gray(0, 0)], [gray(200), gray(0, 0)]]), 1, 1);
    expect(pixels(small)).toEqual([200, 200, 200, 128]);
  });

  it("refuses to enlarge", () => {
    expect(() => boxDownscale(image([[gray(0)]]), 2, 2)).toThrow(/enlarge/);
  });
});

describe("quantize", () => {
  it("snaps brightness ramps to the four tones, darkest to lightest", () => {
    const ramp = image([[gray(0), gray(85), gray(170), gray(255)]]);
    const out = quantize(ramp, palette, { width: 4, height: 1 });
    expect(pixels(out)).toEqual(palette.flatMap(({ rgb }: { rgb: number[] }) => [...rgb, 255]));
  });

  it("outputs only palette tones or full transparency, whatever the input", () => {
    const rows = Array.from({ length: 16 }, (_, y) =>
      Array.from({ length: 16 }, (_, x) =>
        x < 4 && y < 4
          ? gray(0, 0)
          : [x * 16, (y * 16 + x * 5) % 256, 255 - x * 12, 40 + x * 13 + y],
      ),
    );
    const out = quantize(image(rows), palette, { width: 8, height: 8 });
    expect([out.width, out.height]).toEqual([8, 8]);
    expect(findViolations(out, palette)).toEqual([]);
    expect(pixels(out).some((v, i) => i % 4 === 3 && v === 0)).toBe(true);
    expect(pixels(out).some((v, i) => i % 4 === 3 && v === 255)).toBe(true);
  });

  it("turns pixels below the alpha cutoff into transparency", () => {
    const faint = image([[gray(255, 100), gray(255, 200)]]);
    const out = quantize(faint, palette, { width: 2, height: 1 });
    expect(pixels(out)).toEqual([0, 0, 0, 0, ...palette[3]!.rgb, 255]);
  });
});
