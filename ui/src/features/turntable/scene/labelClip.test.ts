// @vitest-environment node
import { fileURLToPath } from "node:url";

import { readPng } from "../../../../scripts/art/png.mjs";
import { ARCHETYPES, buildArchetype, type Shape } from "../label/archetypes";
import { mulberry32 } from "../label/seed";
import { layers } from "./layout";
import { labelClipPath } from "./labelClip";

const { w: SIZE } = layers.label;

/** The built `label-ring` sprite: what the browser draws over the label. */
const sheet = readPng(
  fileURLToPath(new URL("../../../assets/sprites/label-ring.png", import.meta.url)),
);
const opaque = (x: number, y: number) => sheet.data[(y * SIZE + x) * 4 + 3] !== 0;

/** The clear pixels that touch the sprite's edge through other clear pixels: outside the ring. */
function outside(): Set<string> {
  const seen = new Set<string>();
  const stack: [number, number][] = [];
  for (let i = 0; i < SIZE; i++) stack.push([i, 0], [i, SIZE - 1], [0, i], [SIZE - 1, i]);
  while (stack.length > 0) {
    const [x, y] = stack.pop() as [number, number];
    if (x < 0 || y < 0 || x >= SIZE || y >= SIZE || seen.has(`${x},${y}`) || opaque(x, y)) continue;
    seen.add(`${x},${y}`);
    stack.push([x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]);
  }
  return seen;
}

/** The clear pixels 4-connected to the first clear pixel right of the spindle: the label's own region. */
function inside(): Set<string> {
  const seen = new Set<string>();
  const mid = (SIZE - 1) / 2;
  let start = mid;
  while (opaque(start, mid)) start++;
  const stack: [number, number][] = [[start, mid]];
  while (stack.length > 0) {
    const [x, y] = stack.pop() as [number, number];
    if (x < 0 || y < 0 || x >= SIZE || y >= SIZE || seen.has(`${x},${y}`) || opaque(x, y)) continue;
    seen.add(`${x},${y}`);
    stack.push([x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]);
  }
  return seen;
}

/**
 * The clear pixels that are neither outside the ring nor in the label's region: each is walled
 * in by opaque pixels on all four sides, between the ring's outline and its lit line.
 */
function gaps(): string[] {
  const [out, hole] = [outside(), inside()];
  const found: string[] = [];
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      if (!opaque(x, y) && !out.has(`${x},${y}`) && !hole.has(`${x},${y}`)) found.push(`${x},${y}`);
    }
  }
  return found;
}

/** The art pixels a clip path lets through, from its pixel-row rectangles (fractions of the label box). */
function visible(path: string): Set<string> {
  const pixels = new Set<string>();
  for (const m of path.matchAll(/M([\d.]+) ([\d.]+)H([\d.]+)V([\d.]+)H[\d.]+Z/g)) {
    const [x0, y0, x1, y1] = [m[1], m[2], m[3], m[4]].map((n) => Math.round(Number(n) * SIZE)) as [
      number,
      number,
      number,
      number,
    ];
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) pixels.add(`${x},${y}`);
  }
  return pixels;
}

describe("the centre label clip", () => {
  it("equals the interior of the label-ring sheet at every row", () => {
    const region = inside();
    const clip = visible(labelClipPath());
    for (let y = 0; y < SIZE; y++) {
      const hole = [...Array(SIZE).keys()].filter((x) => region.has(`${x},${y}`));
      const [first, last] = [hole[0], hole[hole.length - 1]];
      const row = [...Array(SIZE).keys()].filter((x) => clip.has(`${x},${y}`));
      expect([y, row[0], row[row.length - 1]], `row ${y}`).toEqual([y, first, last]);
      // One run, so nothing between the ends is cut.
      expect(row.length, `row ${y}`).toBe(first === undefined ? 0 : (last as number) - first + 1);
    }
  });

  it("the hole excludes clear pixels that are not 4-connected to the centre", () => {
    const clip = visible(labelClipPath());
    const region = inside();
    expect(region.size).toBeGreaterThan(500);
    // A row's run also covers the opaque spindle between its two ends, which the sprite paints over.
    for (const p of clip) {
      const [x, y] = p.split(",").map(Number) as [number, number];
      expect(region.has(p) || opaque(x, y), `${p} is clear, clipped in and not in the label's region`).toBe(true);
    }
    for (const p of region) expect(clip.has(p), `${p} is in the label's region and clipped out`).toBe(true);
  });

  it("the four diagonal gap runs (5 px each) are outside the clip", () => {
    const found = gaps();
    const mid = (SIZE - 1) / 2;
    const quadrant = (p: string) => {
      const [x, y] = p.split(",").map(Number) as [number, number];
      return `${y < mid ? "top" : "bottom"}-${x < mid ? "left" : "right"}`;
    };
    const perCorner = Object.fromEntries(
      ["top-left", "top-right", "bottom-left", "bottom-right"].map((corner) => [
        corner,
        found.filter((p) => quadrant(p) === corner).length,
      ]),
    );
    expect(perCorner).toEqual({ "top-left": 5, "top-right": 5, "bottom-left": 5, "bottom-right": 5 });
    const clip = visible(labelClipPath());
    for (const p of found) expect(clip.has(p), `gap pixel ${p} shows the label`).toBe(false);
  });

  it("lets no pixel of the clear outside through", () => {
    const out = outside();
    expect(out.size).toBeGreaterThan(0);
    for (const p of visible(labelClipPath())) expect(out.has(p), p).toBe(false);
  });
});

/** Whether the unit-disc point (u, v) is painted by a shape. */
function paints(shape: Shape, u: number, v: number): boolean {
  if (shape.type === "circle") {
    const d = Math.hypot(u - shape.cx, v - shape.cy);
    if (shape.fill !== null) return d <= shape.r;
    return Math.abs(d - shape.r) <= (shape.strokeWidth ?? 0) / 2;
  }
  let inside = false;
  const pts = shape.points;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [[xi, yi], [xj, yj]] = [pts[i] as [number, number], pts[j] as [number, number]];
    if (yi > v !== yj > v && u < ((xj - xi) * (v - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** The art pixels any part of the label covers, sampled 4 x 4 per pixel (a browser blends the rest). */
function covered(shapes: Shape[]): Set<string> {
  const pixels = new Set<string>();
  const r = SIZE / 2;
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      for (let sy = 0; sy < 4; sy++) {
        for (let sx = 0; sx < 4; sx++) {
          const [u, v] = [(x + (sx + 0.5) / 4 - r) / r, (y + (sy + 0.5) / 4 - r) / r];
          if (shapes.some((shape) => paints(shape, u, v))) pixels.add(`${x},${y}`);
        }
      }
    }
  }
  return pixels;
}

describe("a pixel scan of every album label", () => {
  const colours = ["#aa3333", "#3333aa", "#33aa33"];
  const out = outside();
  const walled = new Set(gaps());
  const clip = visible(labelClipPath());

  it("shows the unclipped label past the ring at the corners", () => {
    const escaped = [...covered(buildArchetype("rings", colours, mulberry32(1)))].filter((p) => out.has(p));
    expect(escaped.length).toBeGreaterThanOrEqual(8);
  });

  it.each(ARCHETYPES)("leaves no %s label pixel outside the ring", (name) => {
    for (const seed of [1, 2, 3, 4]) {
      const label = covered(buildArchetype(name, colours, mulberry32(seed)));
      const shown = [...label].filter((p) => clip.has(p));
      expect(shown.length).toBeGreaterThan(100);
      expect(shown.filter((p) => out.has(p))).toEqual([]);
      expect(shown.filter((p) => walled.has(p))).toEqual([]);
    }
  });
});
