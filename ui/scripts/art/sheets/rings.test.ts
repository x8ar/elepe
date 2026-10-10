// @vitest-environment node
import { describe, expect, it } from "vitest";

import { CLEAR, SAGE, circlePoints, findDoubled, findOrphans, getPixel } from "../draw.mjs";
import { readLayout } from "../layout.mjs";
import { findViolations, loadPalette } from "../palette.mjs";
import { pixelHash } from "../png.mjs";
import rings, { RING_RADII } from "./rings.mjs";

const layout = readLayout();
const palette = loadPalette();
const canvas = rings.draw(layout);
const FRAME = 125;
const MIDDLE = 62;

/** Offsets of the opaque pixels of one frame, from the record centre. */
const frameOffsets = (index: number) => {
  const found: string[] = [];
  for (let y = 0; y < FRAME; y++) {
    for (let x = 0; x < FRAME; x++) {
      if (getPixel(canvas, index * FRAME + x, y) !== CLEAR) found.push(`${x - MIDDLE},${y - MIDDLE}`);
    }
  }
  return found.sort();
};

describe("rings sheet", () => {
  it("has one record-sized frame per ring radius, anchored on the record centre", () => {
    expect(rings.count).toBe(33);
    expect(RING_RADII).toHaveLength(33);
    expect(rings.frame(layout)).toEqual({ w: FRAME, h: FRAME });
    expect(rings.anchor(layout)).toEqual({ x: MIDDLE, y: MIDDLE });
    const image = rings.generate(layout, palette);
    expect([image.width, image.height]).toEqual([FRAME * 33, FRAME]);
  });

  it("covers the radii from 26 to 58, between the label and the rim, one step apart", () => {
    expect(RING_RADII[0]).toBe(26);
    expect(RING_RADII.at(-1)).toBe(58);
    RING_RADII.forEach((radius: number, i: number) => expect(radius).toBe(26 + i));
  });

  it("is reproducible: the same layout gives the same pixels (pinned SHA-256)", () => {
    const hash = pixelHash(rings.generate(layout, palette));
    expect(pixelHash(rings.generate(layout, palette))).toBe(hash);
    expect(hash).toBe("82e6d6d1bacd11709965dfe62712eca13c02d6e370e6cb5b130e6dcc634376fa");
  });

  it("uses only the four tones and full transparency", () => {
    expect(findViolations(rings.generate(layout, palette), palette)).toEqual([]);
  });

  it.each([0, 1, 16, 32])("draws exactly one midpoint circle of its radius in frame %i", (index) => {
    const radius = RING_RADII[index] as number;
    const expected = circlePoints(radius)
      .map(([dx, dy]: number[]) => `${dx},${dy}`)
      .sort();
    expect(frameOffsets(index)).toEqual(expected);
    expect(getPixel(canvas, index * FRAME + MIDDLE + radius, MIDDLE)).toBe(SAGE);
  });

  it("keeps every ring whole and clean: no stray or doubled pixel", () => {
    expect(findOrphans(canvas, SAGE)).toEqual([]);
    expect(findDoubled(canvas, SAGE)).toEqual([]);
  });

  it("keeps the frames apart: nothing is drawn in the outer 4 pixels of a frame", () => {
    for (let index = 0; index < 33; index++) {
      for (const [i, line] of [0, 1, 2, 3, 121, 122, 123, 124].entries()) {
        expect([index, i, getPixel(canvas, index * FRAME + line, MIDDLE)]).toEqual([index, i, CLEAR]);
      }
    }
  });
});
