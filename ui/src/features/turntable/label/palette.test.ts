// @vitest-environment node
import { readFileSync } from "node:fs";
import { extractPalette } from "./palette";

type Rgb = [number, number, number];

/** An RGBA image built pixel by pixel from `colorAt`. */
function image(
  width: number,
  height: number,
  colorAt: (x: number, y: number) => Rgb | null,
): Uint8ClampedArray {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const color = colorAt(x, y);
      const at = (y * width + x) * 4;
      data.set(color === null ? [0, 0, 0, 0] : [...color, 255], at);
    }
  }
  return data;
}

const hex = (color: Rgb) => `#${color.map((c) => c.toString(16).padStart(2, "0")).join("")}`;
const channels = (value: string): Rgb => [
  parseInt(value.slice(1, 3), 16),
  parseInt(value.slice(3, 5), 16),
  parseInt(value.slice(5, 7), 16),
];
const luma = (value: string) => {
  const [r, g, b] = channels(value);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const close = (a: string, b: string, tolerance = 2) =>
  channels(a).every((c, i) => Math.abs(c - channels(b)[i]!) <= tolerance);

const RED: Rgb = [200, 40, 30];
const BLUE: Rgb = [30, 60, 190];

/** A real cover read at 64 x 64 RGBA (PIL BILINEAR from the 300 px cover), pinned byte for byte. */
const cover = (id: string): Uint8ClampedArray =>
  new Uint8ClampedArray(readFileSync(new URL(`./fixtures/${id}.rgba`, import.meta.url)));

describe("real-cover fixtures", () => {
  // Pin: green from the start. Also proves git did not rewrite the bytes (`*.rgba binary`).
  it("every real-cover fixture is 64 x 64 RGBA: 16,384 bytes", () => {
    for (const id of [
      "4HPYO1GUQAP77kq7sC0WvS",
      "0hytP3RZLub19AIeoiykuw",
      "22BVJ7Phbagnr8hhECDzqk",
      "4CD94BoI6vtgW8FRcqb08Y",
      "3XBIEuPt853rX8Fn5DbG5s",
      "3RZUXlDgrgHwFmCtn93Nku",
    ]) {
      expect(cover(id)).toHaveLength(64 * 64 * 4);
    }
  });
});

describe("extractPalette", () => {
  // Pins: today's outputs for two uniform covers, taken before R2-D13 changed the extraction.
  it("a uniform chromatic cover gives today's palette", () => {
    const pixels = image(100, 100, () => RED);

    expect(extractPalette(pixels, 100, 100)).toEqual({
      colors: ["#c8281e", "#7c0000"],
      monochrome: true,
    });
  });

  it("a uniform grey cover gives today's palette", () => {
    const pixels = image(100, 100, () => [128, 128, 128]);

    expect(extractPalette(pixels, 100, 100)).toEqual({
      colors: ["#808080", "#3d3d3d"],
      monochrome: true,
    });
  });

  it("returns the dominant colour first and the contrasting one second for a two-colour cover", () => {
    // 60 percent red on the left, 40 percent blue on the right.
    const pixels = image(100, 100, (x) => (x < 60 ? RED : BLUE));

    const palette = extractPalette(pixels, 100, 100);

    expect(palette.colors).toHaveLength(2);
    expect(close(palette.colors[0]!, hex(RED))).toBe(true);
    expect(close(palette.colors[1]!, hex(BLUE))).toBe(true);
    expect(palette.monochrome).toBe(false);
  });

  it("weights colours by the area they cover", () => {
    const pixels = image(100, 100, (x) => (x < 20 ? RED : BLUE));

    expect(close(extractPalette(pixels, 100, 100).colors[0]!, hex(BLUE))).toBe(true);
  });

  it("keeps at most three colours and no two of them close to each other", () => {
    // A horizontal ramp from black to white.
    const pixels = image(256, 64, (x) => [x, x, x]);

    const { colors, monochrome } = extractPalette(pixels, 256, 64);

    expect(colors.length).toBeGreaterThanOrEqual(2);
    expect(colors.length).toBeLessThanOrEqual(3);
    expect(new Set(colors).size).toBe(colors.length);
    expect(monochrome).toBe(false);
    const lumas = colors.map(luma);
    expect(Math.max(...lumas) - Math.min(...lumas)).toBeGreaterThan(100);
  });

  it("picks up a small accent against a large field", () => {
    const pixels = image(100, 100, (x, y) => (x > 80 && y > 80 ? [240, 240, 240] : [20, 20, 22]));

    const palette = extractPalette(pixels, 100, 100);

    expect(luma(palette.colors[0]!)).toBeLessThan(60);
    expect(palette.colors.some((c) => luma(c) > 200)).toBe(true);
  });

  it("flags a near-monochrome cover and adds a darker tone for the fine line", () => {
    // Warm grey with a little deterministic noise.
    const pixels = image(80, 80, (x, y) => {
      const n = (x * 7 + y * 13) % 5;
      return [120 + n, 112 + n, 104 + n];
    });

    const palette = extractPalette(pixels, 80, 80);

    expect(palette.monochrome).toBe(true);
    expect(palette.colors).toHaveLength(2);
    expect(luma(palette.colors[1]!)).toBeLessThan(luma(palette.colors[0]!));
  });

  it("treats an empty or fully transparent image as monochrome", () => {
    const palette = extractPalette(image(10, 10, () => null), 10, 10);

    expect(palette.monochrome).toBe(true);
    expect(palette.colors.length).toBeGreaterThan(0);
    expect(extractPalette(new Uint8ClampedArray(0), 0, 0).monochrome).toBe(true);
  });

  it("gives the same palette for the same pixels", () => {
    const pixels = image(120, 90, (x, y) => ((x >> 3) + (y >> 3)) % 3 === 0 ? RED : (x > 60 ? BLUE : [230, 220, 90]));

    expect(extractPalette(pixels, 120, 90)).toEqual(extractPalette(pixels, 120, 90));
  });

  it("returns colours as lowercase #rrggbb", () => {
    const pixels = image(40, 40, (x) => (x < 20 ? RED : BLUE));

    for (const color of extractPalette(pixels, 40, 40).colors) {
      expect(color).toMatch(/^#[0-9a-f]{6}$/);
    }
  });

  it("handles images that are not square or not a multiple of the sampling grid", () => {
    const pixels = image(301, 47, (x) => (x < 150 ? RED : BLUE));

    const palette = extractPalette(pixels, 301, 47);

    expect(palette.colors).toHaveLength(2);
  });
});
