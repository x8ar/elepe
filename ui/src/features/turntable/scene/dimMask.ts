import { ART_SIZE, anchors, layers } from "./layout";

/**
 * The first art row of the dim: the row under the title bar (`topBar` y + h), which is never dimmed. The dim's box runs
 * from here to the bottom of the art and across its whole width.
 */
export const DIM_TOP = layers.topBar.y + layers.topBar.h;

/** The radius of the platter well's midpoint circle: half the platter's box, less the middle pixel. */
const PLATTER_RADIUS = (layers.platter.w - 1) / 2;

/**
 * How far the midpoint circle of radius `r` reaches to the right of its centre on each row (`dy` from the centre), the
 * outline's own pixels included. It is the circle the chassis generator draws the platter well with (`circlePoints` and
 * `discMask` of `scripts/art/draw.mjs`: Bresenham's midpoint circle, and a pass that drops the L-shaped corners it can
 * leave at the 45 degree seam). The app does not import the generator, and a test compares this with the pixels of
 * `chassis.png`.
 */
function circleReach(r: number): Map<number, number> {
  const points = new Map<string, readonly [number, number]>();
  let x = r;
  let y = 0;
  let d = 1 - r;
  while (x >= y) {
    for (const [a, b] of [
      [x, y],
      [y, x],
    ] as const) {
      for (const sx of [-1, 1]) {
        for (const sy of [-1, 1]) {
          const point = [a * sx, b * sy] as const;
          points.set(point.join(), point);
        }
      }
    }
    y++;
    if (d <= 0) {
      d += 2 * y + 1;
    } else {
      x--;
      d += 2 * (y - x) + 1;
    }
  }
  const kept = new Set(points.keys());
  const has = (px: number, py: number) => kept.has([px, py].join());
  for (const [px, py] of [...points.values()]) {
    if ((has(px - 1, py) || has(px + 1, py)) && (has(px, py - 1) || has(px, py + 1))) points.delete([px, py].join());
  }
  const reach = new Map<number, number>();
  for (const [dx, dy] of points.values()) reach.set(dy, Math.max(reach.get(dy) ?? 0, dx));
  return reach;
}

const PLATTER_REACH = circleReach(PLATTER_RADIUS);

/**
 * Whether the art pixel (x, y) is one of the platter's own pixels in `chassis.png`: the well's midpoint circle around the
 * spindle, its ink outline included (R5-7). Whole art pixels: a pixel is in or out, never partly.
 */
export function inPlatterHole(x: number, y: number): boolean {
  const reach = PLATTER_REACH.get(y - anchors.spindle.y);
  return reach !== undefined && Math.abs(x - anchors.spindle.x) <= reach;
}

/** Whether the art pixel (x, y) is in the sleeve bay, `layers.bay` (R5-7). */
export function inBayHole(x: number, y: number): boolean {
  const { x: bx, y: by, w, h } = layers.bay;
  return x >= bx && x < bx + w && y >= by && y < by + h;
}

/** One run of line pixels: `width` pixels from column `x`, on the art row `y`. */
interface Run {
  x: number;
  y: number;
  width: number;
}

let runs: Run[] | null = null;

/**
 * Every run of line pixels of the dim's full picture, in art coordinates: on each even art row of the dim's box
 * (`DIM_TOP` to the bottom of the art, the whole width), the stretches between the platter's own pixels and the bay,
 * which stay clear. Both masks are cut from this one list, so the half mask can never drift from the full one.
 */
function lineRuns(): Run[] {
  if (runs !== null) return runs;
  const { width, height } = ART_SIZE;
  runs = [];
  for (let y = DIM_TOP; y < height; y++) {
    if (y % 2 !== 0) continue;
    let x = 0;
    while (x < width) {
      if (inPlatterHole(x, y) || inBayHole(x, y)) {
        x += 1;
        continue;
      }
      const start = x;
      while (x < width && !inPlatterHole(x, y) && !inBayHole(x, y)) x += 1;
      runs.push({ x: start, y, width: x - start });
    }
  }
  return runs;
}

/**
 * The SVG data URI of the runs a row filter keeps. The picture is the box itself (a viewBox of the box's size in art
 * pixels, one rect of height 1 per run, never a curve), so the style sheet stretches it over the dither's box and a rect
 * pixel is one art pixel at every scale, anchored on art pixel (0, 0) of the device (the box starts at x 0, and its
 * first row is art row 16, a multiple of 4, so box row r is art row r + 16). The URI has no quote, hash or bracket, so
 * it sits inside a CSS `url("...")`.
 */
function maskOf(keep: (y: number) => boolean, source: Run[] = lineRuns()): string {
  const { width, height } = ART_SIZE;
  const rects = source
    .filter(({ y }) => keep(y))
    .map(({ x, y, width: w }) => `<rect x='${x}' y='${y - DIM_TOP}' width='${w}' height='1'/>`);
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 ${width} ${height - DIM_TOP}' shape-rendering='crispEdges'>${rects.join("")}</svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg).replaceAll("'", "%27")}`;
}

let full: string | null = null;
let half: string | null = null;

/**
 * The dim's full mask, as an SVG data URI (R5-7): `shade` shows through a line on every even art row of the dim's box,
 * except in the platter's own pixels and in the bay, which stay clear. The dim draws it on every tick whose level is 3
 * or more; the ticks only say whether, and which, mask is drawn.
 */
export function dimMask(): string {
  full ??= maskOf(() => true);
  return full;
}

/**
 * The dim's half mask (R5-8), for the interlaced ticks (levels 1 and 2): the full mask's rows that are multiples of 4,
 * one line in four rows, with the same holes. Box row r is art row r + 16 and 16 is a multiple of 4, so the rows kept are
 * the art's own rows 16, 20, 24 and so on.
 */
export function dimMaskHalf(): string {
  half ??= maskOf((y) => y % 4 === 0);
  return half;
}

let wholeRuns: Run[] | null = null;

/**
 * The runs of the hole-free picture (R5-9): the same even art rows of the box as `lineRuns`, but each one a single run
 * across the whole width, with no platter or bay cut out.
 */
function wholeLineRuns(): Run[] {
  if (wholeRuns !== null) return wholeRuns;
  const { width, height } = ART_SIZE;
  wholeRuns = [];
  for (let y = DIM_TOP; y < height; y++) if (y % 2 === 0) wholeRuns.push({ x: 0, y, width });
  return wholeRuns;
}

let whole: string | null = null;
let wholeHalf: string | null = null;

/**
 * The dim's full mask with no holes (R5-9), for a tick that draws the shelf panel under the lines (shelf level 11 or 13):
 * one line across the whole width on every even art row of the box, the platter's pixels and the bay's included, so the
 * panel is lined evenly and no platter or bay shape shows through it. The same conventions and rows as `dimMask`.
 */
export function dimMaskWhole(): string {
  whole ??= maskOf(() => true, wholeLineRuns());
  return whole;
}

/** The hole-free half mask (R5-9), for the interlaced ticks (levels 1 and 2) over a drawn panel: the rows of `dimMaskWhole` that are multiples of 4. */
export function dimMaskWholeHalf(): string {
  wholeHalf ??= maskOf((y) => y % 4 === 0, wholeLineRuns());
  return wholeHalf;
}
