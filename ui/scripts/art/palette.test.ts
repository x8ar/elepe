// @vitest-environment node
import { describe, expect, it } from "vitest";

import { findViolations, loadPalette, paletteFromTokens, snapTone } from "./palette.mjs";
import { readPng } from "./png.mjs";

const fixture = (name: string) => readPng(new URL(`./fixtures/${name}.png`, import.meta.url));

type Rgb = [number, number, number];

const tree = {
  color: {
    ink: { $value: "#000000" },
    shade: { $value: "#555555" },
    sage: { $value: "#aaaaaa" },
    mist: { $value: "#ffffff" },
  },
};

describe("paletteFromTokens", () => {
  it("lists the four tones dark to light with their RGB", () => {
    expect(paletteFromTokens(tree)).toEqual([
      { name: "ink", hex: "#000000", rgb: [0, 0, 0] },
      { name: "shade", hex: "#555555", rgb: [85, 85, 85] },
      { name: "sage", hex: "#aaaaaa", rgb: [170, 170, 170] },
      { name: "mist", hex: "#ffffff", rgb: [255, 255, 255] },
    ]);
  });

  it("rejects a tree that lacks a tone", () => {
    const three = { ink: tree.color.ink, shade: tree.color.shade, sage: tree.color.sage };
    expect(() => paletteFromTokens({ color: three })).toThrow(/mist/);
  });

  it("rejects a value that is not a six digit hex colour", () => {
    expect(() => paletteFromTokens({ color: { ...tree.color, ink: { $value: "red" } } })).toThrow(
      /ink/,
    );
  });
});

describe("loadPalette", () => {
  it("reads the tones of the brief from design/tokens/tokens.json", () => {
    expect(loadPalette().map((tone: { hex: string }) => tone.hex)).toEqual([
      "#1c211d",
      "#4b5747",
      "#8e9a82",
      "#dde3cf",
    ]);
  });
});

describe("findViolations", () => {
  const palette = loadPalette();

  it("passes an image of palette tones and full transparency", () => {
    expect(findViolations(fixture("in-palette"), palette)).toEqual([]);
  });

  it("passes full transparency whatever its colour channels hold", () => {
    expect(findViolations(fixture("transparent"), palette)).toEqual([]);
  });

  it("flags opaque pixels that are not a tone", () => {
    expect(findViolations(fixture("off-palette"), palette)).toEqual([
      { x: 3, y: 0, reason: "off-palette" },
      { x: 1, y: 2, reason: "off-palette" },
    ]);
  });

  it("flags a semi-transparent pixel even when its colour is a tone", () => {
    expect(findViolations(fixture("semi-transparent"), palette)).toEqual([
      { x: 2, y: 1, reason: "semi-transparent" },
    ]);
  });
});

describe("snapTone", () => {
  const palette = loadPalette();

  it("maps every tone to itself", () => {
    const indices = palette.map(({ rgb }: { rgb: number[] }) => snapTone(...(rgb as Rgb), palette));
    expect(indices).toEqual([0, 1, 2, 3]);
  });

  it("maps other colours to the tone of the nearest brightness", () => {
    expect(snapTone(0, 0, 0, palette)).toBe(0);
    expect(snapTone(255, 255, 255, palette)).toBe(3);
    expect(snapTone(90, 90, 90, palette)).toBe(1);
    expect(snapTone(160, 160, 160, palette)).toBe(2);
  });

  it("judges brightness, not hue", () => {
    // Saturated red is dark in luma terms (about 76), so it lands on shade, not on a light tone.
    expect(snapTone(255, 0, 0, palette)).toBe(1);
  });
});
