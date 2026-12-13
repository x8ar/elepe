// @vitest-environment node
import { readFileSync } from "node:fs";
import { distance, extractPalette, toLab } from "./palette";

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
const lab = (value: string) => toLab(...channels(value));
const chromaOf = (value: Rgb) => Math.hypot(toLab(...value)[1], toLab(...value)[2]);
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
    // The patch is aligned with the 4 x 4 sampling blocks, so its share of the points is its share of the pixels.
    const inPatch = (x: number, y: number) => x >= 72 && y >= 72;
    let patch = 0;
    for (let y = 0; y < 100; y++) for (let x = 0; x < 100; x++) if (inPatch(x, y)) patch += 1;
    expect(patch / (100 * 100)).toBeGreaterThanOrEqual(0.05);
    const pixels = image(100, 100, (x, y) => (inPatch(x, y) ? [240, 240, 240] : [20, 20, 22]));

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

  it("a vivid accent of about 15 % over a neutral grey field is colour 1", () => {
    // The field must be neutral (R = G = B): the accent leads when share x (0.25 + chroma / 0.08)
    // beats the field's, so an 85 % cream field of chroma 0.03 would rightly win.
    const grey: Rgb = [150, 150, 150];
    const pixels = image(100, 100, (x) => (x < 16 ? RED : grey));

    const palette = extractPalette(pixels, 100, 100);

    expect(chromaOf(RED)).toBeGreaterThan(0.19);
    expect(close(palette.colors[0]!, hex(RED))).toBe(true);
    expect(palette.colors.some((c) => close(c, hex(grey)))).toBe(true);
    expect(palette.monochrome).toBe(false);
  });

  it("colour 2 is the candidate with the largest lightness contrast, not the second most salient", () => {
    const green: Rgb = [30, 140, 60];
    const dark: Rgb = [25, 25, 28];
    // 50 % red, 31 % green (close to red in lightness), 19 % near-black (far from red in lightness).
    const pixels = image(64, 64, (x) => (x < 32 ? RED : x < 52 ? green : dark));
    const [red, grn, drk] = [RED, green, dark].map((c) => toLab(...c)) as [
      ReturnType<typeof toLab>,
      ReturnType<typeof toLab>,
      ReturnType<typeof toLab>,
    ];
    const salience = (share: number, l: ReturnType<typeof toLab>) => share * (0.25 + Math.hypot(l[1], l[2]) / 0.08);
    expect(Math.abs(grn[0] - red[0])).toBeLessThan(0.05);
    expect(distance(grn, red)).toBeGreaterThanOrEqual(0.12);
    expect(distance(drk, red)).toBeGreaterThanOrEqual(0.12);
    expect(Math.abs(drk[0] - red[0])).toBeGreaterThan(Math.abs(grn[0] - red[0]));
    expect(salience(0.31, grn)).toBeGreaterThan(salience(0.19, drk));
    expect(salience(0.5, red)).toBeGreaterThan(salience(0.31, grn));

    const palette = extractPalette(pixels, 64, 64);

    expect(close(palette.colors[0]!, hex(RED))).toBe(true);
    expect(close(palette.colors[1]!, hex(dark))).toBe(true);
    expect(close(palette.colors[2]!, hex(green))).toBe(true);
  });

  it("the larger area leads when two colours have the same chroma", () => {
    // 70 % light yellow, 30 % dark blue, of about equal chroma: a lightness tie-break would pick the smaller.
    const yellow: Rgb = [235, 205, 70];
    const navy: Rgb = [25, 48, 140];
    expect(Math.abs(chromaOf(yellow) - chromaOf(navy))).toBeLessThan(0.02);
    expect(toLab(...yellow)[0]).toBeGreaterThan(toLab(...navy)[0]);
    const pixels = image(100, 100, (x) => (x < 68 ? yellow : navy));

    const palette = extractPalette(pixels, 100, 100);

    expect(close(palette.colors[0]!, hex(yellow))).toBe(true);
    expect(close(palette.colors[1]!, hex(navy))).toBe(true);
  });

  it("at most three colours, and every pair at least 0.12 apart in OKLab", () => {
    const areas: Rgb[] = [RED, BLUE, [230, 200, 60], [40, 160, 60], [220, 220, 220]];
    // Five uniform areas of 22 %, 22 %, 19 %, 19 % and 18 %: the shown colour equals the centre.
    const pixels = image(64, 64, (x) => areas[x < 14 ? 0 : x < 28 ? 1 : x < 40 ? 2 : x < 52 ? 3 : 4]!);

    const { colors } = extractPalette(pixels, 64, 64);

    expect(colors.length).toBeGreaterThanOrEqual(2);
    expect(colors.length).toBeLessThanOrEqual(3);
    for (const color of colors) expect(areas.some((a) => close(color, hex(a)))).toBe(true);
    colors.forEach((a, i) =>
      colors.slice(i + 1).forEach((b) => expect(distance(lab(a), lab(b))).toBeGreaterThanOrEqual(0.12)),
    );
  });

  it("palette.ts uses no Math.random, no Date and no performance.now", () => {
    const source = readFileSync(new URL("./palette.ts", import.meta.url), "utf8")
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/\/\/.*$/gm, "");

    expect(source).not.toMatch(/Math\.random|\bDate\b|performance\.now/);
  });

  it("a contrast that covers 4 % of the points is kept and a contrast that covers 2 % is not", () => {
    // On a 64 x 64 cover one point is a 2 x 2 block: 4 x 10 points (8 x 20 px) is 3.9 %, 2 x 10 points (4 x 20 px) is 1.95 %.
    const field: Rgb = [20, 20, 22];
    const light: Rgb = [240, 240, 240];
    const kept = image(64, 64, (x, y) => (x < 8 && y < 20 ? light : field));
    const dropped = image(64, 64, (x, y) => (x < 4 && y < 20 ? light : field));

    const withContrast = extractPalette(kept, 64, 64);
    const without = extractPalette(dropped, 64, 64);

    expect(withContrast.monochrome).toBe(false);
    expect(withContrast.colors).toHaveLength(2);
    expect(close(withContrast.colors[1]!, hex(light))).toBe(true);
    expect(without.monochrome).toBe(true);
  });

  // The expected hexes are the output of the approved prototype v3 ('compare3-0.5.json'): exact, no tolerance.
  it.each([
    ["4HPYO1GUQAP77kq7sC0WvS", "BALLIN DE VERDAD", ["#aa485b", "#d0cdc2", "#ac9e92"]],
    ["0hytP3RZLub19AIeoiykuw", "1000mg", ["#2ab9ed", "#2c2d9e", "#4378e5"]],
    ["22BVJ7Phbagnr8hhECDzqk", "LOS FLAVORZ", ["#f3605a", "#553b3c", "#a94036"]],
    ["4CD94BoI6vtgW8FRcqb08Y", "Underwater", ["#081c1d", "#71aba5", "#20514f"]],
    ["3XBIEuPt853rX8Fn5DbG5s", "TRES CREUS", ["#f2f3ee", "#020d15"]],
    ["3RZUXlDgrgHwFmCtn93Nku", "Please Behave Radio Vol.1", ["#ffffff", "#000000"]],
  ])("a real cover gives exactly the prototype hexes: %s (%s)", (id, _title, colors) => {
    expect(extractPalette(cover(id), 64, 64)).toEqual({ colors, monochrome: false });
  });

  it("a chromatic cluster is shown by the face of its brightest and most chromatic members, not by its whole mean: BALLIN DE VERDAD gives #aa485b, not #a44a5a", () => {
    // #a44a5a is the whole mean of the rose cluster (prototype v2); the shadows inside the suit darken it.
    const [lead] = extractPalette(cover("4HPYO1GUQAP77kq7sC0WvS"), 64, 64).colors;

    expect(lead).toBe("#aa485b");
    expect(lead).not.toBe("#a44a5a");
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
