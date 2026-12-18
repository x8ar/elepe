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

let cached: string | null = null;

/**
 * The dim's one mask, as an SVG data URI (R5-7): `shade` shows through a line on every even art row of the dim's box
 * (`DIM_TOP` to the bottom of the art, the whole width), except in the platter's own pixels and in the bay, which stay
 * clear. The picture is the box itself (a viewBox of the box's size in art pixels, one rect of height 1 per run of line
 * pixels, never a curve), so the style sheet stretches it over the dither's box and a rect pixel is one art pixel at
 * every scale, anchored on art pixel (0, 0) of the device (the box starts at x 0, and its first row is art row 16, an
 * even row, so box row r is art row r + 16). It is the same for every level of the dim: the ticks only say whether it
 * is drawn. The URI has no quote, hash or bracket, so it sits inside a CSS `url("...")`.
 */
export function dimMask(): string {
  if (cached !== null) return cached;
  const { width, height } = ART_SIZE;
  const rects: string[] = [];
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
      rects.push(`<rect x='${start}' y='${y - DIM_TOP}' width='${x - start}' height='1'/>`);
    }
  }
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 ${width} ${height - DIM_TOP}' shape-rendering='crispEdges'>${rects.join("")}</svg>`;
  cached = `data:image/svg+xml,${encodeURIComponent(svg).replaceAll("'", "%27")}`;
  return cached;
}
