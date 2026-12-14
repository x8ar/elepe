// @vitest-environment node
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";

import { readPng } from "../../../../scripts/art/png.mjs";
import { ARCHETYPES, buildArchetype, type Shape } from "../label/archetypes";
import { mulberry32 } from "../label/seed";
import { layers } from "./layout";
import { labelFactor, labelShift } from "../motion/flipFrames";
import { LABEL_CLIP_IDS, labelClipPath, labelClipPaths } from "./labelClip";

const { w: SIZE } = layers.label;

/** The frames of the `label-ring` sheet: the ring at 100, 70 and 35 % of the label's width (R2-D8). */
const FRAMES = [0, 1, 2] as const;
/** How much of its width the label keeps at each frame (`SQUASH_WIDTHS`, and 1 for the ring as it is). */
const FACTORS = [1, 0.7, 0.35] as const;
type Frame = (typeof FRAMES)[number];

/** The built `label-ring` sprite: what the browser draws over the label. */
const sheet = readPng(
  fileURLToPath(new URL("../../../assets/sprites/label-ring.png", import.meta.url)),
);
/** Whether a pixel of a frame of the sprite is opaque; a frame the sprite does not hold yet is an error. */
function opaque(frame: Frame, x: number, y: number): boolean {
  const column = frame * SIZE + x;
  if (column >= sheet.width) throw new Error(`frame ${frame} is not in the built sprite (art:build is pending)`);
  return sheet.data[(y * sheet.width + column) * 4 + 3] !== 0;
}

/** The clear pixels that touch the frame's edge through other clear pixels: outside the ring. */
function outside(frame: Frame): Set<string> {
  const seen = new Set<string>();
  const stack: [number, number][] = [];
  for (let i = 0; i < SIZE; i++) stack.push([i, 0], [i, SIZE - 1], [0, i], [SIZE - 1, i]);
  while (stack.length > 0) {
    const [x, y] = stack.pop() as [number, number];
    if (x < 0 || y < 0 || x >= SIZE || y >= SIZE || seen.has(`${x},${y}`) || opaque(frame, x, y)) continue;
    seen.add(`${x},${y}`);
    stack.push([x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]);
  }
  return seen;
}

/** The clear pixels 4-connected to the first clear pixel right of the spindle: the label's own region. */
function inside(frame: Frame): Set<string> {
  const seen = new Set<string>();
  const mid = (SIZE - 1) / 2;
  let start = mid;
  while (opaque(frame, start, mid)) start++;
  const stack: [number, number][] = [[start, mid]];
  while (stack.length > 0) {
    const [x, y] = stack.pop() as [number, number];
    if (x < 0 || y < 0 || x >= SIZE || y >= SIZE || seen.has(`${x},${y}`) || opaque(frame, x, y)) continue;
    seen.add(`${x},${y}`);
    stack.push([x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]);
  }
  return seen;
}

/**
 * The clear pixels that are neither outside the ring nor in the label's region: each is walled
 * in by opaque pixels on all four sides, between the ring's outline and its lit line.
 */
function gaps(frame: Frame): string[] {
  const [out, hole] = [outside(frame), inside(frame)];
  const found: string[] = [];
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      if (!opaque(frame, x, y) && !out.has(`${x},${y}`) && !hole.has(`${x},${y}`)) found.push(`${x},${y}`);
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

describe("the built sprite", () => {
  it("holds the three frames the clip is read from (pending until art:build after the approval)", () => {
    expect(sheet.width).toBe(FRAMES.length * SIZE);
  });
});

describe("the centre label clip of today", () => {
  it("is unchanged: the clip of frame 0 is the single-frame clip, path for path (pinned SHA-256 of the path)", () => {
    const path = labelClipPath();
    expect(path.length).toBe(1600);
    expect(createHash("sha256").update(path).digest("hex")).toBe(
      "73624516f5f17ec4cdc87f879a98b6b43aeefc99cf637d2e6bfa1be6bd72e655",
    );
    expect(labelClipPath(0)).toBe(path);
  });

  it("the four diagonal gap runs of the full ring (5 px each) are outside the clip", () => {
    const found = gaps(0);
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
    const clip = visible(labelClipPath(0));
    for (const p of found) expect(clip.has(p), `gap pixel ${p} shows the label`).toBe(false);
  });

  it("shows the unclipped label past the full ring at the corners", () => {
    const escaped = [...covered(buildArchetype("rings", ["#aa3333", "#3333aa", "#33aa33"], mulberry32(1)), 1, 0)].filter(
      (p) => outside(0).has(p),
    );
    expect(escaped.length).toBeGreaterThanOrEqual(8);
  });
});

describe("one clip per frame of the sheet", () => {
  it("exports a path per frame, the same as labelClipPath of that frame", () => {
    expect(labelClipPaths).toHaveLength(FRAMES.length);
    FRAMES.forEach((frame) => expect(labelClipPaths[frame]).toBe(labelClipPath(frame)));
    expect(new Set(labelClipPaths).size).toBe(FRAMES.length);
  });

  it("each clip is narrower than the one before: the hole squashes with the ring", () => {
    const widest = FRAMES.map((frame) => {
      const columns = [...visible(labelClipPaths[frame] as string)].map((p) => Number(p.split(",")[0]));
      return Math.max(...columns) - Math.min(...columns) + 1;
    });
    expect(widest).toEqual([35, 24, 10]);
  });
});

describe("the squashed label sits on its hole (R2-D8)", () => {
  /** The middle of a clip's hole, in art pixels from the label's left edge: the middle of its widest run. */
  const middle = (frame: Frame) => {
    const columns = [...visible(labelClipPaths[frame] as string)].map((p) => Number(p.split(",")[0]));
    return (Math.min(...columns) + Math.max(...columns) + 1) / 2;
  };

  it("the shift is the hole's middle less the label's own middle: none at 100 %, half a pixel left at 70 % and 35 %", () => {
    const labelMiddle = SIZE / 2;
    expect(FRAMES.map(middle)).toEqual([19.5, 19, 19]);
    FRAMES.forEach((frame) => {
      const width = ([100, 70, 35] as const)[frame];
      expect(labelShift(width), `frame ${frame}`).toBe(middle(frame) - labelMiddle);
      expect(labelFactor(width)).toBe(FACTORS[frame]);
    });
  });

  it("the clip has one id per frame, the first being the clip of today", () => {
    expect(LABEL_CLIP_IDS).toHaveLength(FRAMES.length);
    expect(new Set(LABEL_CLIP_IDS).size).toBe(FRAMES.length);
    expect(LABEL_CLIP_IDS[0]).toBe("elepe-label-clip");
  });
});

describe.each(FRAMES)("the centre label clip at frame %i", (frame) => {
  it("equals the interior of that frame of the label-ring sheet at every row", () => {
    const region = inside(frame);
    const clip = visible(labelClipPath(frame));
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
    const clip = visible(labelClipPath(frame));
    const region = inside(frame);
    expect(region.size).toBeGreaterThan(frame === 0 ? 500 : 200);
    // A row's run also covers the opaque spindle between its two ends, which the sprite paints over.
    for (const p of clip) {
      const [x, y] = p.split(",").map(Number) as [number, number];
      expect(region.has(p) || opaque(frame, x, y), `${p} is clear, clipped in and not in the label's region`).toBe(true);
    }
    for (const p of region) expect(clip.has(p), `${p} is in the label's region and clipped out`).toBe(true);
  });

  it("lets no pixel of the clear outside through, and none of the walled-in gaps", () => {
    const [out, walled] = [outside(frame), new Set(gaps(frame))];
    expect(out.size).toBeGreaterThan(0);
    for (const p of visible(labelClipPath(frame))) {
      expect([p, out.has(p), walled.has(p)]).toEqual([p, false, false]);
    }
  });

  it("covers no opaque pixel of its frame but the spindle's, and reaches no corner", () => {
    const clip = visible(labelClipPath(frame));
    const mid = (SIZE - 1) / 2;
    for (const p of clip) {
      const [x, y] = p.split(",").map(Number) as [number, number];
      // Where the clip meets the ring it stops at the ring's own pixels: only the spindle is opaque inside it.
      if (opaque(frame, x, y)) expect([p, Math.abs(x - mid) <= 3 && Math.abs(y - mid) <= 2]).toEqual([p, true]);
      // The corners of the cell are never inside the ring, whatever its width.
      expect([p, Math.hypot(x + 0.5 - SIZE / 2, y + 0.5 - SIZE / 2) < SIZE / 2]).toEqual([p, true]);
    }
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

/**
 * The art pixels any part of the label covers, sampled 4 x 4 per pixel (a browser blends the rest), with
 * the label squashed across by `factor` about its middle and then moved `shift` art pixels (the vector label's
 * `scaleX` and the half pixel that puts its middle on the middle of the squashed hole).
 */
function covered(shapes: Shape[], factor: number, shift: number): Set<string> {
  const pixels = new Set<string>();
  const r = SIZE / 2;
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      for (let sy = 0; sy < 4; sy++) {
        for (let sx = 0; sx < 4; sx++) {
          const [u, v] = [(x + (sx + 0.5) / 4 - r - shift) / r / factor, (y + (sy + 0.5) / 4 - r) / r];
          if (shapes.some((shape) => paints(shape, u, v))) pixels.add(`${x},${y}`);
        }
      }
    }
  }
  return pixels;
}

describe.each(FRAMES)("a pixel scan of every album label at frame %i", (frame) => {
  const colours = ["#aa3333", "#3333aa", "#33aa33"];
  const factor = FACTORS[frame];
  // The factor and the shift the scene writes for this frame's width (100, 70 or 35 %).
  const width = ([100, 70, 35] as const)[frame];
  const shift = labelShift(width);

  it.each(ARCHETYPES)("leaves no %s label pixel outside the ring", (name) => {
    const [out, walled, clip] = [outside(frame), new Set(gaps(frame)), visible(labelClipPath(frame))];
    for (const seed of [1, 2, 3, 4]) {
      const label = covered(buildArchetype(name, colours, mulberry32(seed)), factor, shift);
      const shown = [...label].filter((p) => clip.has(p));
      expect(shown.length).toBeGreaterThan(frame === 0 ? 100 : 40);
      expect(shown.filter((p) => out.has(p))).toEqual([]);
      expect(shown.filter((p) => walled.has(p))).toEqual([]);
    }
  });
});
