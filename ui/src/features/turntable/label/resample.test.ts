// @vitest-environment node
import { readFileSync } from "node:fs";
import { resample } from "./resample";

/**
 * The reference outputs are Pillow's: `Image.frombytes('RGBA', (w, h), pattern).resize((64, 64),
 * Image.BILINEAR)`, made by `fixtures/make_resample_fixture.py` (Pillow 12.3.0). The pattern is
 * defined there and identically here: an LCG (state = state * 1664525 + 1013904223 mod 2^32,
 * starting at 1, stepped once per colour channel in raster order), each channel
 * (gradient + (state >> 24)) >> 1 with gradients R = x * 255 / (w - 1), G = y * 255 / (h - 1),
 * B = (7x + 13y) mod 256 (integer divisions), alpha 255.
 */
function pattern(width: number, height: number): Uint8ClampedArray {
  const data = new Uint8ClampedArray(width * height * 4);
  let state = 1;
  let at = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const gradient = [
        Math.floor((x * 255) / (width - 1)),
        Math.floor((y * 255) / (height - 1)),
        (7 * x + 13 * y) % 256,
      ];
      for (const base of gradient) {
        state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
        data[at++] = (base + (state >>> 24)) >> 1;
      }
      data[at++] = 255;
    }
  }
  return data;
}

const fixture = (name: string): Uint8ClampedArray =>
  new Uint8ClampedArray(readFileSync(new URL(`./fixtures/${name}`, import.meta.url)));

/** The first byte where two buffers differ, so a failure names it. */
function firstDifference(got: Uint8ClampedArray, expected: Uint8ClampedArray): string {
  const at = expected.findIndex((byte, i) => got[i] !== byte);
  return at < 0 ? "none" : `offset ${at}: expected ${expected[at]}, got ${got[at]}`;
}

describe("resample (Pillow BILINEAR, bit-exact)", () => {
  it("resamples a 300 x 300 pattern to 64 x 64 exactly like Pillow", () => {
    const expected = fixture("resample-300-to-64.rgba");

    const got = resample(pattern(300, 300), 300, 300, 64, 64);

    expect(got.length).toBe(64 * 64 * 4);
    expect(firstDifference(got, expected)).toBe("none");
  });

  it("resamples a non-square 300 x 200 pattern to 64 x 64 exactly like Pillow", () => {
    const expected = fixture("resample-300x200-to-64.rgba");

    const got = resample(pattern(300, 200), 300, 200, 64, 64);

    expect(firstDifference(got, expected)).toBe("none");
  });

  it("returns a 64 x 64 input unchanged, as a copy", () => {
    const input = pattern(64, 64);

    const got = resample(input, 64, 64, 64, 64);

    expect(got).toEqual(input);
    expect(got).not.toBe(input);
  });

  it("keeps a flat colour exactly, edges included", () => {
    const flat = new Uint8ClampedArray(300 * 200 * 4).fill(0);
    for (let i = 0; i < flat.length; i += 4) flat.set([200, 30, 90, 255], i);

    const got = resample(flat, 300, 200, 64, 64);

    for (let i = 0; i < got.length; i += 4) {
      expect([...got.subarray(i, i + 4)]).toEqual([200, 30, 90, 255]);
    }
  });

  it("keeps a fully transparent image fully transparent", () => {
    const got = resample(new Uint8ClampedArray(300 * 300 * 4), 300, 300, 64, 64);

    expect(got.every((byte) => byte === 0)).toBe(true);
  });
});
