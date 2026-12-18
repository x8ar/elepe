// @vitest-environment node
import { fileURLToPath } from "node:url";

import layout from "../../../../../design/art/layout.json";
import { readPng } from "../../../../scripts/art/png.mjs";
import { DIM_TOP, dimMask, dimMaskHalf, inBayHole, inPlatterHole } from "./dimMask";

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
