// @vitest-environment node
import { existsSync, readFileSync } from "node:fs";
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

/** The hand-over of round 4: the palettes and family counts the approved prototype gives the 30 shelf covers. */
interface HandOver {
  id: string;
  before: string[];
  colors: string[];
  families: number;
  monochrome: boolean;
}
const handOver = JSON.parse(
  readFileSync(new URL("./fixtures/expected-30.json", import.meta.url), "utf8"),
) as HandOver[];
const expected = (id: string): HandOver => handOver.find((entry) => entry.id === id)!;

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
      "4w81uLwtHNI0rgoLYBJCIT",
      "6qFUIhNdmvQcOBFFSIa46e",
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
      families: 1,
    });
  });

  it("a uniform grey cover gives today's palette", () => {
    const pixels = image(100, 100, () => [128, 128, 128]);

    expect(extractPalette(pixels, 100, 100)).toEqual({
      colors: ["#808080", "#3d3d3d"],
      monochrome: true,
      families: 0,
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
    expect(palette.families).toBe(0);
    expect(extractPalette(new Uint8ClampedArray(0), 0, 0)).toMatchObject({ monochrome: true, families: 0 });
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
  // Pin since 5.71, green from the start in round 4: these five covers keep their hexes. LOS FLAVORZ moved
  // and is in "colour families" below.
  it.each([
    ["4HPYO1GUQAP77kq7sC0WvS", "BALLIN DE VERDAD", ["#aa485b", "#d0cdc2", "#ac9e92"]],
    ["0hytP3RZLub19AIeoiykuw", "1000mg", ["#2ab9ed", "#2c2d9e", "#4378e5"]],
    ["4CD94BoI6vtgW8FRcqb08Y", "Underwater", ["#081c1d", "#71aba5", "#20514f"]],
    ["3XBIEuPt853rX8Fn5DbG5s", "TRES CREUS", ["#f2f3ee", "#020d15"]],
    ["3RZUXlDgrgHwFmCtn93Nku", "Please Behave Radio Vol.1", ["#ffffff", "#000000"]],
  ])("a real cover gives exactly the prototype hexes: %s (%s)", (id, _title, colors) => {
    expect(extractPalette(cover(id), 64, 64)).toMatchObject({ colors, monochrome: false });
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

describe("colour families (R4-2)", () => {
  const SLATE: Rgb = [58, 72, 112];
  const GREY: Rgb = [70, 70, 70];
  const WHITE: Rgb = [240, 240, 240];
  const BLACK: Rgb = [20, 20, 22];
  const hueOf = (value: Rgb) => {
    const [, a, b] = toLab(...value);
    return ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360;
  };
  const gapOf = (p: Rgb, q: Rgb) => {
    const apart = Math.abs(hueOf(p) - hueOf(q));
    return Math.min(apart, 360 - apart);
  };

  /** The 8-bit colour near OKLab (L, chroma, hue) whose own hue, as measured, is the nearest to `hue`. */
  function colourAt(L: number, chroma: number, hue: number): Rgb {
    const [a, b] = [chroma * Math.cos((hue * Math.PI) / 180), chroma * Math.sin((hue * Math.PI) / 180)];
    const [l, m, s] = [
      (L + 0.3963377774 * a + 0.2158037573 * b) ** 3,
      (L - 0.1055613458 * a - 0.0638541728 * b) ** 3,
      (L - 0.0894841775 * a - 1.291485548 * b) ** 3,
    ];
    const encode = (v: number) => {
      const c = v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055;
      return Math.round(Math.min(1, Math.max(0, c)) * 255);
    };
    const base = [
      encode(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
      encode(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
      encode(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
    ];
    let best: Rgb = [base[0]!, base[1]!, base[2]!];
    let error = Infinity;
    for (const dr of [-2, -1, 0, 1, 2]) {
      for (const dg of [-2, -1, 0, 1, 2]) {
        for (const db of [-2, -1, 0, 1, 2]) {
          const candidate = [base[0]! + dr, base[1]! + dg, base[2]! + db].map((v) =>
            Math.min(255, Math.max(0, v)),
          ) as Rgb;
          const [cl, ca, cb] = toLab(...candidate);
          const apart = Math.abs(hueOf(candidate) - hue);
          const off = Math.min(apart, 360 - apart);
          if (Math.abs(cl - L) < 0.01 && Math.abs(Math.hypot(ca, cb) - chroma) < 0.01 && off < error) {
            [best, error] = [candidate, off];
          }
        }
      }
    }
    return best;
  }

  // Pins, green from the start: the same cover gives the same palette, now with its families.
  it("the palette is the same on two runs over the same read", () => {
    const first = extractPalette(cover("22BVJ7Phbagnr8hhECDzqk"), 64, 64);

    expect(extractPalette(cover("22BVJ7Phbagnr8hhECDzqk"), 64, 64)).toEqual(first);
  });

  it("three hue families: the palette is the head of each, the most salient first (LOS FLAVORZ)", () => {
    const palette = extractPalette(cover("22BVJ7Phbagnr8hhECDzqk"), 64, 64);

    // Today three reds: #f3605a #553b3c #a94036. Round 4 takes the red, the green and the blue.
    expect(palette).toEqual({ colors: ["#f3605a", "#799828", "#51a1cb"], monochrome: false, families: 3 });
    expect(palette.colors).toEqual(expected("22BVJ7Phbagnr8hhECDzqk").colors);
  });

  it("two families and one missing: it takes the third place and colours 1 and 2 stay (4w81u)", () => {
    const id = "4w81uLwtHNI0rgoLYBJCIT";
    const palette = extractPalette(cover(id), 64, 64);

    // The orange family holds colours 1 and 3 of before; the blue is a family with no colour in the palette.
    expect(palette).toEqual({ colors: ["#dd8950", "#162832", "#0c6396"], monochrome: false, families: 2 });
    expect(palette.colors.slice(0, 2)).toEqual(expected(id).before.slice(0, 2));
    expect(palette.colors[2]).not.toBe(expected(id).before[2]);
  });

  it("three families with a grey second colour: the heads of the three, and the grey leaves (6qFUI)", () => {
    const id = "6qFUIhNdmvQcOBFFSIa46e";
    const palette = extractPalette(cover(id), 64, 64);

    expect(palette).toEqual({ colors: ["#aadbfc", "#d1a96b", "#88ae69"], monochrome: false, families: 3 });
    expect(expected(id).before).toContain("#6c6b57");
    expect(palette.colors).not.toContain("#6c6b57");
  });

  // Eight of the 30 covers have a read in the repo: the three that change and five that do not.
  const read = handOver.filter((entry) => existsSync(new URL(`./fixtures/${entry.id}.rgba`, import.meta.url)));

  it.each(read.map((entry) => [entry.id, entry.colors, entry.families] as const))(
    "a real cover gives the palette and the families of expected-30.json: %s",
    (id, colors, families) => {
      expect(extractPalette(cover(id), 64, 64)).toEqual({ colors, monochrome: false, families });
    },
  );

  it("two families and one is missing, with only two colours before: the family's head is the third colour", () => {
    // 47 % red, 34 % grey, 19 % a dark slate that is 0.07 from the grey: it cannot be a third colour,
    // so today's palette is red and grey. Slate is a family of its own (chroma 0.070, 100 degrees from red).
    const pixels = image(64, 64, (x) => (x < 30 ? RED : x < 52 ? GREY : SLATE));
    expect(Math.abs(toLab(...SLATE)[0] - toLab(...GREY)[0])).toBeLessThan(0.05);
    expect(distance(toLab(...SLATE), toLab(...GREY))).toBeLessThan(0.12);
    expect(gapOf(RED, SLATE)).toBeGreaterThan(100);

    const palette = extractPalette(pixels, 64, 64);

    expect(palette.families).toBe(2);
    expect(palette.colors).toHaveLength(3);
    expect(palette.colors.slice(0, 2)).toEqual(["#c8281e", "#464646"]);
    expect(close(palette.colors[2]!, hex(SLATE))).toBe(true);
  });

  // The slate patch is aligned with the 2 x 2 sampling blocks of a 64 x 64 cover: 1,024 points, so a patch of
  // 3 x 17 points is 4.98 % and one of 4 x 16 points is 6.25 %.
  const withPatch = (left: number, rows: number) =>
    image(64, 64, (x, y) => (x >= left && y < rows ? SLATE : x < 20 ? RED : x < 42 ? WHITE : BLACK));

  it("a family of less than 6 % does not count, and the palette stays as it was", () => {
    const palette = extractPalette(withPatch(58, 34), 64, 64);

    expect(palette.families).toBe(1);
    expect(palette.colors.map((c) => c.length)).toEqual([7, 7, 7]);
    expect(palette.colors[0]).toBe("#c8281e");
    expect(palette.colors).toEqual(extractPalette(image(64, 64, (x) => (x < 20 ? RED : x < 42 ? WHITE : BLACK)), 64, 64).colors);
  });

  it("a family of 6 % or more counts: the third colour is its head", () => {
    const palette = extractPalette(withPatch(56, 32), 64, 64);

    expect(palette.families).toBe(2);
    expect(palette.colors).toHaveLength(3);
    expect(palette.colors.slice(0, 2)).toEqual(["#c8281e", "#f0f0f0"]);
    expect(close(palette.colors[2]!, hex(SLATE))).toBe(true);
  });

  it.each([
    ["on one side of 0 degrees", 100, 144, 146],
    ["across 0 degrees, on the pink side", 338, 22, 24],
    ["across 0 degrees, with the head on the other side", 22, 338, 336],
  ])("hues 44 degrees apart are one family and 46 are two: %s", (_name, head, near, far) => {
    const [p, same, other] = [colourAt(0.55, 0.12, head), colourAt(0.75, 0.12, near), colourAt(0.75, 0.12, far)];
    expect(gapOf(p, same)).toBeGreaterThan(43.5);
    expect(gapOf(p, same)).toBeLessThan(44.5);
    expect(gapOf(p, other)).toBeGreaterThan(45.5);
    expect(gapOf(p, other)).toBeLessThan(46.5);

    expect(extractPalette(image(64, 64, (x) => (x < 32 ? p : same)), 64, 64).families).toBe(1);
    expect(extractPalette(image(64, 64, (x) => (x < 32 ? p : other)), 64, 64).families).toBe(2);
  });

  it("a blue cover in three shades keeps today's hexes and reports one family", () => {
    const shades: Rgb[] = [BLUE, [90, 120, 225], [10, 25, 100]];

    const palette = extractPalette(image(64, 64, (x) => shades[x < 24 ? 0 : x < 44 ? 1 : 2]!), 64, 64);

    expect(palette).toEqual({ colors: ["#1e3cbe", "#5a78e1", "#0a1964"], monochrome: false, families: 1 });
  });

  it("a grey cover reports no family and a palette of today", () => {
    const palette = extractPalette(image(256, 64, (x) => [x, x, x]), 256, 64);

    expect(palette).toEqual({ colors: ["#5b5b5b", "#f3f3f3", "#b7b7b7"], monochrome: false, families: 0 });
  });

  it("a grey that leads and three families: the palette is the three heads, the most salient first", () => {
    // 77 % grey leads by area; three muted colours of 7.8 % each, 80 to 100 degrees apart, are three families.
    const violet: Rgb = [85, 85, 165];
    const rose: Rgb = [225, 130, 120];
    const olive: Rgb = [160, 160, 90];
    const pixels = image(64, 64, (x, y) =>
      y < 20 && x < 48 ? (x < 16 ? violet : x < 32 ? rose : olive) : [128, 128, 128],
    );

    const palette = extractPalette(pixels, 64, 64);

    expect(palette.families).toBe(3);
    expect(palette.monochrome).toBe(false);
    expect(palette.colors).toHaveLength(3);
    expect(palette.colors.some((c) => close(c, hex([128, 128, 128])))).toBe(false);
    // Salience follows chroma here, as the shares are equal: violet 0.125, rose 0.119, olive 0.092.
    [violet, rose, olive].forEach((colour, i) => expect(close(palette.colors[i]!, hex(colour))).toBe(true));
  });
});
