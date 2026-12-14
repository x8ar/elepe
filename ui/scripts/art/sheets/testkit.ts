// Checks every sheet shares: shape, palette, pinned pixels, and a few readers
// that the sheet tests use to look inside a frame.
import { expect, it } from "vitest";

import { CLEAR, getPixel } from "../draw.mjs";
import { readLayout } from "../layout.mjs";
import { findViolations, loadPalette } from "../palette.mjs";
import { pixelHash } from "../png.mjs";

export const layout = readLayout();
export const palette = loadPalette();

type Layout = ReturnType<typeof readLayout>;
type Palette = ReturnType<typeof loadPalette>;
type Canvas = { width: number; height: number; px: Uint8Array };
type Sheet = {
  name: string;
  count: number;
  frame: (layout: Layout) => { w: number; h: number };
  anchor: (layout: Layout) => { x: number; y: number };
  draw: (layout: Layout) => Canvas;
  generate: (layout: Layout, palette: Palette) => { width: number; height: number; data: Uint8Array };
};

type Expected = {
  count: number;
  frame: { w: number; h: number };
  anchor: { x: number; y: number };
  /** SHA-256 of the pixels, pinned so that any change to the sheet is deliberate. */
  hash: string;
};

/** The tests every sheet must pass: its strip, its anchor, the palette and a pinned hash. */
export function itIsASheet(sheet: Sheet, expected: Expected) {
  it("is a row of frames of the size the layout expects, with its anchor", () => {
    expect(sheet.count).toBe(expected.count);
    expect(sheet.frame(layout)).toEqual(expected.frame);
    expect(sheet.anchor(layout)).toEqual(expected.anchor);
    const image = sheet.generate(layout, palette);
    expect([image.width, image.height]).toEqual([expected.frame.w * expected.count, expected.frame.h]);
  });

  it("uses only the four tones and full transparency", () => {
    expect(findViolations(sheet.generate(layout, palette), palette)).toEqual([]);
  });

  it("is reproducible: the same layout gives the same pixels (pinned SHA-256)", () => {
    const hash = pixelHash(sheet.generate(layout, palette));
    expect(pixelHash(sheet.generate(layout, palette))).toBe(hash);
    expect(hash).toBe(expected.hash);
  });
}

/** A reader for one frame of a canvas: `at(x, y)` is a tone index or CLEAR. */
export const frameReader = (canvas: Canvas, frameWidth: number, index: number) => ({
  at: (x: number, y: number) => getPixel(canvas, index * frameWidth + x, y),
  /** Offsets (x,y) of every opaque pixel, as "x,y" strings. */
  opaque: (frameHeight = canvas.height) => {
    const found: string[] = [];
    for (let y = 0; y < frameHeight; y++) {
      for (let x = 0; x < frameWidth; x++) {
        if (getPixel(canvas, index * frameWidth + x, y) !== CLEAR) found.push(`${x},${y}`);
      }
    }
    return found;
  },
  /** Offsets of every pixel of a tone. */
  of: (tone: number) => {
    const found: string[] = [];
    for (let y = 0; y < canvas.height; y++) {
      for (let x = 0; x < frameWidth; x++) {
        if (getPixel(canvas, index * frameWidth + x, y) === tone) found.push(`${x},${y}`);
      }
    }
    return found;
  },
});
