// @vitest-environment node
import { fileURLToPath } from "node:url";

import layout from "../../../../../design/art/layout.json";
import { readPng } from "../../../../scripts/art/png.mjs";
import { DIM_TOP, dimMask, dimMaskHalf, dimMaskWhole, dimMaskWholeHalf, inBayHole, inPlatterHole } from "./dimMask";

const { platter, bay, topBar } = layout.layers;
const chassis = readPng(fileURLToPath(new URL("../../../assets/sprites/chassis.png", import.meta.url)));
const { width: W, height: H } = layout.size;

const colourAt = (x: number, y: number) => chassis.data.slice((y * chassis.width + x) * 4, (y * chassis.width + x) * 4 + 4).join(",");

/**
 * The platter's own pixels in `chassis.png`, found the way the maintainer's prototype found them: inside the platter's
 * box, every pixel that is not the background colour reached from the box's four corners through 4-neighbours (the
 * ink outline of the well is part of the platter).
 */
function platterPixels(): Set<string> {
  const [x0, y0, x1, y1] = [platter.x, platter.y, platter.x + platter.w, platter.y + platter.h];
  const background = colourAt(x0, y0);
  const outside = new Set<string>();
  const stack: [number, number][] = [
    [x0, y0],
    [x1 - 1, y0],
    [x0, y1 - 1],
    [x1 - 1, y1 - 1],
  ];
  while (stack.length > 0) {
    const [x, y] = stack.pop()!;
    if (x < x0 || x >= x1 || y < y0 || y >= y1 || outside.has(`${x},${y}`) || colourAt(x, y) !== background) continue;
    outside.add(`${x},${y}`);
    stack.push([x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]);
  }
  const pixels = new Set<string>();
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) if (!outside.has(`${x},${y}`)) pixels.add(`${x},${y}`);
  return pixels;
}

/** The mask's SVG, decoded from the data URI. */
const svgOf = (uri: string) => decodeURIComponent(uri.replace(/^data:image\/svg\+xml,/, ""));

/** The art pixels the mask's rects light, in art rows (the box's row 0 is art row `DIM_TOP`). */
function lit(uri: string): Set<string> {
  const pixels = new Set<string>();
  for (const [, attributes] of svgOf(uri).matchAll(/<rect\b([^>]*)\/>/g)) {
    const read = (name: string) => Number(attributes!.match(new RegExp(`\\b${name}='(\\d+)'`))?.[1]);
    const [x, y, w, h] = [read("x"), read("y"), read("width"), read("height")];
    for (let dy = 0; dy < h; dy++) for (let dx = 0; dx < w; dx++) pixels.add(`${x + dx},${y + dy + DIM_TOP}`);
  }
  return pixels;
}

describe("the dim's mask (R5-7)", () => {
  it("the platter hole is exactly the platter's own pixels of chassis.png: every pixel of the sprite agrees, the ink outline included", () => {
    const want = platterPixels();
    // The prototype found 14,729 pixels; the test would pass on an empty flood fill, so the count is pinned too.
    expect(want.size).toBe(14729);
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) expect(inPlatterHole(x, y), `${x},${y}`).toBe(want.has(`${x},${y}`));
    }
  });

  it("the bay hole is exactly layers.bay, and nothing outside it", () => {
    let inside = 0;
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const want = x >= bay.x && x < bay.x + bay.w && y >= bay.y && y < bay.y + bay.h;
        if (want) inside += 1;
        expect(inBayHole(x, y), `${x},${y}`).toBe(want);
      }
    }
    expect(inside).toBe(bay.w * bay.h);
  });

  it("the dim's box starts on the row under the title bar and runs to the bottom of the art, 200 x 284 art pixels", () => {
    expect(DIM_TOP).toBe(topBar.y + topBar.h);
    expect(DIM_TOP).toBe(16);
    expect(svgOf(dimMask())).toContain(`viewBox='0 0 ${W} ${H - DIM_TOP}'`);
  });

  it("a line pixel is on every even art row of the box that is not a hole, and nowhere else: no hole pixel holds a line", () => {
    const pixels = lit(dimMask());
    let lines = 0;
    for (let y = DIM_TOP; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const hole = inPlatterHole(x, y) || inBayHole(x, y);
        const want = y % 2 === 0 && !hole;
        if (want) lines += 1;
        expect(pixels.has(`${x},${y}`), `${x},${y}`).toBe(want);
      }
    }
    expect(pixels.size).toBe(lines);
    // Every lit pixel is in the box: nothing above the first row or beyond the art.
    for (const pixel of pixels) {
      const [x, y] = pixel.split(",").map(Number) as [number, number];
      expect(x >= 0 && x < W && y >= DIM_TOP && y < H, pixel).toBe(true);
    }
    // Counted again from the sprite itself: 142 even rows of 200 pixels, less the flood-filled platter and the bay on them.
    const platterSet = platterPixels();
    let clear = 0;
    for (let y = DIM_TOP; y < H; y += 2) {
      for (let x = 0; x < W; x++) {
        if (platterSet.has(`${x},${y}`) || (x >= bay.x && x < bay.x + bay.w && y >= bay.y && y < bay.y + bay.h)) clear += 1;
      }
    }
    expect(lines).toBe(((H - DIM_TOP) / 2) * W - clear);
  });

  it("the platter and the bay are clear on the even rows they span: the mask has gaps there and the title bar rows have none of its lines", () => {
    const pixels = lit(dimMask());
    // The middle of the platter on an even row, and the middle of the bay on an even row, hold no line.
    expect(pixels.has("78,132")).toBe(false);
    expect(pixels.has("145,206")).toBe(false);
    // A pixel of the chassis outside both, on an even row, does.
    expect(pixels.has("5,132")).toBe(true);
    expect(pixels.has("150,100")).toBe(true);
    for (const pixel of pixels) expect(Number(pixel.split(",")[1]) % 2).toBe(0);
  });

  it("is whole art pixels only: crisp edges, one row high rects on integer cells, no curve, no blend, and each run as long as it can be", () => {
    const svg = svgOf(dimMask());
    expect(svg).toMatch(/shape-rendering='crispEdges'/);
    expect(svg).not.toMatch(/<(circle|ellipse|path|polygon|clipPath|mask|g|image|filter|linearGradient|radialGradient)\b|opacity|fill-opacity|transform|blur/i);
    const rects = [...svg.matchAll(/<rect\b([^>]*)\/>/g)].map((match) => {
      const read = (name: string) => match[1]!.match(new RegExp(`\\b${name}='([^']*)'`))?.[1];
      return { x: read("x"), y: read("y"), w: read("width"), h: read("height") };
    });
    expect(rects.length).toBeGreaterThan(0);
    for (const rect of rects) {
      for (const value of Object.values(rect)) expect(value, JSON.stringify(rect)).toMatch(/^\d+$/);
      expect(rect.h).toBe("1");
      expect(Number(rect.y) % 2).toBe(0);
    }
    // Two runs of the same row never touch: a run ends where a hole begins or at the edge of the art.
    const byRow = new Map<string, { x: number; w: number }[]>();
    for (const rect of rects) byRow.set(rect.y!, [...(byRow.get(rect.y!) ?? []), { x: Number(rect.x), w: Number(rect.w) }]);
    for (const [row, runs] of byRow) {
      runs.sort((a, b) => a.x - b.x);
      runs.slice(1).forEach((run, i) => expect(run.x, `row ${row}`).toBeGreaterThan(runs[i]!.x + runs[i]!.w));
    }
  });

  it("is one picture for every level and is safe inside a CSS url(\"...\"): no quote, hash or bracket, and the same string every time", () => {
    const uri = dimMask();
    expect(uri.startsWith("data:image/svg+xml,")).toBe(true);
    expect(uri).not.toMatch(/["#<>']/);
    expect(dimMask()).toBe(uri);
  });
});

describe("the dim's half mask, for the interlaced ticks (R5-8)", () => {
  it("is exactly the full mask's rows that are multiples of 4 (art rows, so one line in four rows), and nothing else", () => {
    const full = lit(dimMask());
    const half = lit(dimMaskHalf());
    const want = new Set([...full].filter((pixel) => Number(pixel.split(",")[1]) % 4 === 0));
    expect(want.size).toBeGreaterThan(0);
    expect(want.size).toBeLessThan(full.size);
    expect(half).toEqual(want);
    // Every row the half mask lights is a multiple of 4, and it lights the whole of each such row the full mask does.
    const rows = (pixels: Set<string>) => new Set([...pixels].map((pixel) => Number(pixel.split(",")[1])));
    for (const row of rows(half)) expect(row % 4, `row ${row}`).toBe(0);
    expect([...rows(half)].sort((a, b) => a - b)).toEqual([...rows(full)].filter((row) => row % 4 === 0).sort((a, b) => a - b));
    // Exactly one row in four of the dim's 284: art rows 16, 20, 24 ... 296.
    expect(rows(half).size).toBe((H - DIM_TOP) / 4);
  });

  it("keeps the same holes: no hole pixel holds a line, and every non-hole pixel of a row that is a multiple of 4 does", () => {
    const pixels = lit(dimMaskHalf());
    for (let y = DIM_TOP; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const hole = inPlatterHole(x, y) || inBayHole(x, y);
        expect(pixels.has(`${x},${y}`), `${x},${y}`).toBe(y % 4 === 0 && !hole);
      }
    }
  });

  it("is the same picture as the full one but for its rows: the same viewBox, crisp whole-pixel rects, and a safe, stable data URI", () => {
    const [full, half] = [svgOf(dimMask()), svgOf(dimMaskHalf())];
    const header = (svg: string) => svg.match(/^<svg[^>]*>/)?.[0];
    expect(header(half)).toBe(header(full));
    expect(half).toMatch(/shape-rendering='crispEdges'/);
    // Each rect of the half mask is one of the full mask's, character for character: it is derived from the same runs.
    const fullRects = new Set(full.match(/<rect\b[^>]*\/>/g));
    const halfRects = half.match(/<rect\b[^>]*\/>/g)!;
    expect(halfRects.length).toBeGreaterThan(0);
    expect(halfRects.length).toBeLessThan(fullRects.size);
    for (const rect of halfRects) expect(fullRects.has(rect), rect).toBe(true);
    const uri = dimMaskHalf();
    expect(uri.startsWith("data:image/svg+xml,")).toBe(true);
    expect(uri).not.toMatch(/["#<>']/);
    expect(uri).not.toBe(dimMask());
    expect(dimMaskHalf()).toBe(uri);
  });
});

describe("the hole-free masks, for the dim over a shown panel (R5-9)", () => {
  /** The rects of a mask's SVG, as the numbers they carry. */
  const rectsOf = (uri: string) =>
    [...svgOf(uri).matchAll(/<rect\b([^>]*)\/>/g)].map((match) => {
      const read = (name: string) => Number(match[1]!.match(new RegExp(`\\b${name}='(\\d+)'`))?.[1]);
      return { x: read("x"), y: read("y"), w: read("width"), h: read("height") };
    });

  it("the whole mask is one rect across the full width on every even row of the 200 x 284 box, rows 0 to 282, with no hole in it", () => {
    const rects = rectsOf(dimMaskWhole());
    expect(rects).toHaveLength(142);
    expect(rects.map((rect) => rect.y)).toEqual(Array.from({ length: 142 }, (_, row) => row * 2));
    for (const rect of rects) expect(rect, `row ${rect.y}`).toEqual({ x: 0, y: rect.y, w: 200, h: 1 });
    expect(rects.at(-1)!.y).toBe(282);
    // Every pixel of an even art row is lit, the platter's and the bay's included, and no other pixel is.
    const pixels = lit(dimMaskWhole());
    expect(pixels.size).toBe(142 * W);
    for (let y = DIM_TOP; y < H; y++) {
      for (let x = 0; x < W; x++) expect(pixels.has(`${x},${y}`), `${x},${y}`).toBe(y % 2 === 0);
    }
    expect(pixels.has("78,132")).toBe(true);
    expect(pixels.has("145,206")).toBe(true);
  });

  it("the whole half mask is exactly the whole mask's rows that are multiples of 4: one rect across the full width on every row multiple of 4 (box rows 0 to 280), 71 rows", () => {
    const rects = rectsOf(dimMaskWholeHalf());
    expect(rects).toHaveLength(71);
    expect(rects.map((rect) => rect.y)).toEqual(Array.from({ length: 71 }, (_, row) => row * 4));
    for (const rect of rects) expect(rect, `row ${rect.y}`).toEqual({ x: 0, y: rect.y, w: 200, h: 1 });
    const whole = lit(dimMaskWhole());
    const want = new Set([...whole].filter((pixel) => Number(pixel.split(",")[1]) % 4 === 0));
    expect(lit(dimMaskWholeHalf())).toEqual(want);
    expect(want.size).toBe(71 * W);
  });

  it("each is the holed mask with its holes filled: every pixel of the holed picture is lit in the hole-free one, and the rows are the same", () => {
    for (const [holed, whole] of [
      [dimMask(), dimMaskWhole()],
      [dimMaskHalf(), dimMaskWholeHalf()],
    ] as const) {
      const [a, b] = [lit(holed), lit(whole)];
      for (const pixel of a) expect(b.has(pixel), pixel).toBe(true);
      expect(b.size).toBeGreaterThan(a.size);
      const rows = (pixels: Set<string>) => new Set([...pixels].map((pixel) => Number(pixel.split(",")[1])));
      expect(rows(b)).toEqual(rows(a));
    }
  });

  it("follows the same SVG conventions as the holed masks: the same viewBox and crisp edges, whole-pixel rects only, and a safe, stable data URI of its own", () => {
    const header = (svg: string) => svg.match(/^<svg[^>]*>/)?.[0];
    for (const [uri, other] of [
      [dimMaskWhole(), dimMask()],
      [dimMaskWholeHalf(), dimMaskHalf()],
    ] as const) {
      const svg = svgOf(uri);
      expect(header(svg)).toBe(header(svgOf(other)));
      expect(svg).toMatch(/viewBox='0 0 200 284'/);
      expect(svg).toMatch(/shape-rendering='crispEdges'/);
      expect(svg).not.toMatch(/<(circle|ellipse|path|polygon|clipPath|mask|g|image|filter|linearGradient|radialGradient)\b|opacity|fill-opacity|transform|blur/i);
      expect(uri.startsWith("data:image/svg+xml,")).toBe(true);
      expect(uri).not.toMatch(/["#<>']/);
      expect(uri).not.toBe(other);
    }
    expect(dimMaskWhole()).not.toBe(dimMaskWholeHalf());
    expect(dimMaskWhole()).toBe(dimMaskWhole());
    expect(dimMaskWholeHalf()).toBe(dimMaskWholeHalf());
  });
});
