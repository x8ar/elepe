// @vitest-environment node
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";

import { readPng } from "../../../../scripts/art/png.mjs";
import { ARCHETYPES, buildArchetype, type Shape } from "../label/archetypes";
import { mulberry32 } from "../label/seed";
import { layers } from "./layout";
import { labelFactor, labelShift } from "../motion/flipFrames";
import { DISC_SIZES, RECORD_SIZE, cellOffset, labelSize, ringSizeFrame } from "../motion/recordSizes";
import { LABEL_CLIP_IDS, SIZE_CLIP_IDS, labelClipPath, labelClipPaths, sizeClipPath } from "./labelClip";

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

/** A ring of a built sprite: its side in art pixels and whether one of its pixels is opaque. */
interface Ring {
  n: number;
  opaque: (x: number, y: number) => boolean;
}

/** A frame of the `label-ring` sheet as a ring. */
const frameRing = (frame: Frame): Ring => ({ n: SIZE, opaque: (x, y) => opaque(frame, x, y) });

/** The built `record-size` sprite: the rings of the flight sizes are its frames 6 to 11. */
const flightSheet = readPng(
  fileURLToPath(new URL("../../../assets/sprites/record-size.png", import.meta.url)),
);

/** The ring of the label of a disc of `size`, cut out of its frame of the built sprite (it sits on the cell's middle). */
function sizeRing(size: number): Ring {
  const [n, cell] = [labelSize(size), layers.record.w];
  const [at, origin] = [cellOffset(n), (ringSizeFrame(size) as number) * cell];
  return {
    n,
    opaque: (x, y) => flightSheet.data[((at + y) * flightSheet.width + origin + at + x) * 4 + 3] !== 0,
  };
}

/** The clear pixels that touch the ring's edge through other clear pixels: outside the ring. */
function outsideOf({ n, opaque: isOpaque }: Ring): Set<string> {
  const seen = new Set<string>();
  const stack: [number, number][] = [];
  for (let i = 0; i < n; i++) stack.push([i, 0], [i, n - 1], [0, i], [n - 1, i]);
  while (stack.length > 0) {
    const [x, y] = stack.pop() as [number, number];
    if (x < 0 || y < 0 || x >= n || y >= n || seen.has(`${x},${y}`) || isOpaque(x, y)) continue;
    seen.add(`${x},${y}`);
    stack.push([x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]);
  }
  return seen;
}

/** The clear pixels 4-connected to the first clear pixel right of the spindle: the label's own region. */
function insideOf({ n, opaque: isOpaque }: Ring): Set<string> {
  const seen = new Set<string>();
  // An even ring has no middle pixel: its spindle sits on the four pixels round the middle of its box.
  const mid = Math.floor((n - 1) / 2);
  let start = mid;
  while (isOpaque(start, mid)) start++;
  const stack: [number, number][] = [[start, mid]];
  while (stack.length > 0) {
    const [x, y] = stack.pop() as [number, number];
    if (x < 0 || y < 0 || x >= n || y >= n || seen.has(`${x},${y}`) || isOpaque(x, y)) continue;
    seen.add(`${x},${y}`);
    stack.push([x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]);
  }
  return seen;
}

/**
 * The clear pixels that are neither outside the ring nor in the label's region: each is walled
 * in by opaque pixels on all four sides, between the ring's outline and its lit line.
 */
function gapsOf(ring: Ring): string[] {
  const [out, hole] = [outsideOf(ring), insideOf(ring)];
  const found: string[] = [];
  for (let y = 0; y < ring.n; y++) {
    for (let x = 0; x < ring.n; x++) {
      if (!ring.opaque(x, y) && !out.has(`${x},${y}`) && !hole.has(`${x},${y}`)) found.push(`${x},${y}`);
    }
  }
  return found;
}

const outside = (frame: Frame) => outsideOf(frameRing(frame));
const inside = (frame: Frame) => insideOf(frameRing(frame));
const gaps = (frame: Frame) => gapsOf(frameRing(frame));

/** The art pixels a clip path lets through, from its pixel-row rectangles (fractions of the label box, `side` across). */
function visible(path: string, side = SIZE): Set<string> {
  const pixels = new Set<string>();
  for (const m of path.matchAll(/M([\d.]+) ([\d.]+)H([\d.]+)V([\d.]+)H[\d.]+Z/g)) {
    const [x0, y0, x1, y1] = [m[1], m[2], m[3], m[4]].map((n) => Math.round(Number(n) * side)) as [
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

  it("the flip's two squashed clips are unchanged (pinned SHA-256 of each path, green from the start of 5.69e)", () => {
    const hash = (frame: number) => createHash("sha256").update(labelClipPath(frame)).digest("hex");
    expect(labelClipPath(1).length).toBe(1596);
    expect(hash(1)).toBe("08eeb7cc160bec231a14e927db11d9f063f209a4c0d3c8ca6eb45ba0c5dfa452");
    expect(labelClipPath(2).length).toBe(1606);
    expect(hash(2)).toBe("40271c266dd57d9a45801d6537a6db36ed06f763f30e8aebd9f86524728baf26");
    expect([...LABEL_CLIP_IDS]).toEqual(["elepe-label-clip", "elepe-label-clip-70", "elepe-label-clip-35"]);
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
 * `scaleX` and the half pixel that puts its middle on the middle of the squashed hole). `side` is the label's box
 * across (the unit disc is scaled to it, as a disc in flight scales the label to its own hole) and `turn` the
 * angle in degrees the platter has turned it, about its middle. With `among`, only those pixels are scanned.
 */
function covered(shapes: Shape[], factor: number, shift: number, side = SIZE, turn = 0, among?: Set<string>): Set<string> {
  const pixels = new Set<string>();
  const r = side / 2;
  const [cos, sin] = [Math.cos((turn * Math.PI) / 180), Math.sin((turn * Math.PI) / 180)];
  for (let y = 0; y < side; y++) {
    for (let x = 0; x < side; x++) {
      if (among !== undefined && !among.has(`${x},${y}`)) continue;
      for (let sy = 0; sy < 4; sy++) {
        for (let sx = 0; sx < 4; sx++) {
          const [px, py] = [(x + (sx + 0.5) / 4 - r - shift) / r / factor, (y + (sy + 0.5) / 4 - r) / r];
          // The point of the unturned label that lands here once the label is turned by `turn`.
          const [u, v] = [px * cos + py * sin, -px * sin + py * cos];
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

describe("one clip per flight size (5.69e)", () => {
  const SIZES = [...DISC_SIZES];

  it("has one id per size, in the table's order, none of them the flip's", () => {
    expect(SIZE_CLIP_IDS).toHaveLength(SIZES.length);
    expect(new Set(SIZE_CLIP_IDS).size).toBe(SIZES.length);
    for (const id of SIZE_CLIP_IDS) expect(LABEL_CLIP_IDS).not.toContain(id);
    expect(new Set([...SIZE_CLIP_IDS, ...LABEL_CLIP_IDS]).size).toBe(SIZES.length + LABEL_CLIP_IDS.length);
  });

  it("is a clip of its own for each of the six sizes, narrower than the one before", () => {
    const paths = SIZES.map((size) => sizeClipPath(size));
    expect(new Set(paths).size).toBe(SIZES.length);
    const widest = SIZES.map((size, k) => {
      const columns = [...visible(paths[k] as string, labelSize(size))].map((p) => Number(p.split(",")[0]));
      return Math.max(...columns) - Math.min(...columns) + 1;
    });
    expect(widest).toEqual([...widest].sort((a, b) => a - b));
    expect(new Set(widest).size).toBe(widest.length);
  });

  it("has none for a size that is not one of the six: the record's clip is labelClipPath(0)", () => {
    for (const size of [RECORD_SIZE, 90, 0, 82.5]) expect(() => sizeClipPath(size), `size ${size}`).toThrow(RangeError);
  });

  it("is built from the sheet's own drawing: each ring is at the size of its label hole, a ring of its own", () => {
    for (const size of SIZES) {
      expect(sizeRing(size).n).toBe(labelSize(size));
      expect(insideOf(sizeRing(size)).size, `size ${size}`).toBeGreaterThan(200);
    }
  });
});

describe.each([...DISC_SIZES])("the label clip of the flight size %i (5.69e)", (size) => {
  const ring = sizeRing(size);
  const n = labelSize(size);

  it("equals the interior of that size's ring frame at every row", () => {
    const region = insideOf(ring);
    const clip = visible(sizeClipPath(size), n);
    for (let y = 0; y < n; y++) {
      const hole = [...Array(n).keys()].filter((x) => region.has(`${x},${y}`));
      const [first, last] = [hole[0], hole[hole.length - 1]];
      const row = [...Array(n).keys()].filter((x) => clip.has(`${x},${y}`));
      expect([y, row[0], row[row.length - 1]], `row ${y}`).toEqual([y, first, last]);
      // One run, so nothing between the ends is cut.
      expect(row.length, `row ${y}`).toBe(first === undefined ? 0 : (last as number) - first + 1);
    }
  });

  it("is exactly the 4-connected interior: no clear pixel the ring walls in or leaves outside is let through", () => {
    const clip = visible(sizeClipPath(size), n);
    const region = insideOf(ring);
    for (const p of region) expect(clip.has(p), `${p} is in the label's region and clipped out`).toBe(true);
    // A row's run also covers the opaque spindle between its two ends, which the sprite paints over.
    for (const p of clip) {
      const [x, y] = p.split(",").map(Number) as [number, number];
      expect(region.has(p) || ring.opaque(x, y), `${p} is clear, clipped in and not in the label's region`).toBe(true);
    }
    const [out, walled] = [outsideOf(ring), new Set(gapsOf(ring))];
    expect(out.size).toBeGreaterThan(0);
    // The flight rings have their diagonal gaps inked (the sheet's `fillGaps`), so no walled-in pixel is left.
    expect(walled.size).toBe(0);
    for (const p of clip) expect([p, out.has(p)]).toEqual([p, false]);
  });

  it("covers no opaque pixel of its ring but the spindle's, and reaches no corner", () => {
    const clip = visible(sizeClipPath(size), n);
    for (const p of clip) {
      const [x, y] = p.split(",").map(Number) as [number, number];
      // Where the clip meets the ring it stops at the ring's own pixels: only the spindle cap is opaque inside it.
      if (ring.opaque(x, y)) {
        expect([p, Math.abs(x + 0.5 - n / 2) <= 2.5 && Math.abs(y + 0.5 - n / 2) <= 2.5]).toEqual([p, true]);
      }
      expect([p, Math.hypot(x + 0.5 - n / 2, y + 0.5 - n / 2) < n / 2]).toEqual([p, true]);
    }
  });

  it("is in fractions of the ring's own box: every number is the pixel over the ring's side, in 0 to 1", () => {
    const path = sizeClipPath(size);
    const numbers = [...path.matchAll(/[\d.]+/g)].map((m) => Number(m[0]));
    expect(numbers.length).toBeGreaterThan(0);
    for (const value of numbers) {
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThanOrEqual(1);
      expect(Math.abs(value * n - Math.round(value * n)), `${value} x ${n}`).toBeLessThan(1e-4);
    }
  });
});

describe("a pixel scan of every album label at every flight size, every 15 degrees of its turn (5.69e)", () => {
  const colours = ["#aa3333", "#3333aa", "#33aa33"];
  /** The angles the platter can stop on while the label is drawn: every 15 degrees of a full turn. */
  const TURNS = Array.from({ length: 24 }, (_, step) => step * 15);

  describe.each([...DISC_SIZES])("at size %i", (size) => {
    const ring = sizeRing(size);
    const n = labelSize(size);
    const [out, walled, clip] = [outsideOf(ring), new Set(gapsOf(ring)), visible(sizeClipPath(size), n)];

    it("would show the unclipped label past the ring at the corners, so the scan can fail", () => {
      const label = covered(buildArchetype("rings", colours, mulberry32(1)), 1, 0, n);
      expect([...label].filter((p) => out.has(p)).length).toBeGreaterThanOrEqual(4);
    });

    it.each(ARCHETYPES)("leaves no %s label pixel outside the ring", (name) => {
      for (const seed of [1, 2]) {
        const shapes = buildArchetype(name, colours, mulberry32(seed));
        for (const turn of TURNS) {
          const shown = [...covered(shapes, 1, 0, n, turn, clip)];
          expect(shown.length, `seed ${seed}, turn ${turn}`).toBeGreaterThan(size < 90 ? 15 : 25);
          expect(shown.filter((p) => out.has(p)), `seed ${seed}, turn ${turn}`).toEqual([]);
          expect(shown.filter((p) => walled.has(p)), `seed ${seed}, turn ${turn}`).toEqual([]);
        }
      }
    });
  });
});
