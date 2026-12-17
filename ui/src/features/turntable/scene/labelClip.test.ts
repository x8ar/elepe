// @vitest-environment node
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";

import { readPng } from "../../../../scripts/art/png.mjs";
import { ARCHETYPES, buildArchetype, labelFor, type Shape } from "../label/archetypes";
import type { Palette } from "../label/palette";
import { mulberry32 } from "../label/seed";
import { layers } from "./layout";
import { labelFactor, labelShift } from "../motion/flipFrames";
import { DISC_SIZES, RECORD_SIZE, cellOffset, discSizeFrame, holeSize, labelSize, ringSizeFrame } from "../motion/recordSizes";
import { LABEL_CLIP_IDS, SIZE_CLIP_IDS, labelClipPath, labelClipPaths, sizeClipPath } from "./labelClip";

const { w: SIZE } = layers.label;

/** The frames of the `label-ring` sheet: the ring at 100, 70 and 35 % of the label's width (R2-D8). */
const FRAMES = [0, 1, 2] as const;
/** How much of its width the label keeps at each frame (`SQUASH_WIDTHS`, and 1 for the ring as it is). */
const FACTORS = [1, 0.7, 0.35] as const;
type Frame = (typeof FRAMES)[number];

const sprite = (name: string) => readPng(fileURLToPath(new URL(`../../../assets/sprites/${name}.png`, import.meta.url)));

/** The built `label-ring` sprite: what the browser draws over the label. */
const sheet = sprite("label-ring");
/** The built `record-size` sprite: the discs of the flight sizes are its frames 0 to 11, their rings 12 to 23. */
const flightSheet = sprite("record-size");
/** The built `spindle` sprite (one 5 x 5 frame) and the `record` sprite: the hole is the spindle's silhouette (R3-2). */
const spindleSheet = sprite("spindle");
const recordSheet = sprite("record");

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

/** The ring of the label of a disc of `size`, cut out of its frame of the built sprite (it sits on the cell's middle). */
function sizeRing(size: number): Ring {
  const [n, cell] = [labelSize(size), layers.record.w];
  const [at, origin] = [cellOffset(n), (ringSizeFrame(size) as number) * cell];
  return {
    n,
    opaque: (x, y) => flightSheet.data[((at + y) * flightSheet.width + origin + at + x) * 4 + 3] !== 0,
  };
}

/** The disc of `size` seen through its label's box: whether the disc's own pixel is opaque (the hole must find it clear). */
function discOpaque(size: number, x: number, y: number): boolean {
  if (size === RECORD_SIZE) {
    const at = layers.label.x - layers.record.x;
    return recordSheet.data[((at + y) * recordSheet.width + at + x) * 4 + 3] !== 0;
  }
  const [n, cell] = [labelSize(size), layers.record.w];
  const [at, origin] = [cellOffset(n), (discSizeFrame(size) as number) * cell];
  return flightSheet.data[((at + y) * flightSheet.width + origin + at + x) * 4 + 3] !== 0;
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

/**
 * The clear pixels 4-connected to the ring's middle: the whole inside of the ring. The spindle is no longer in the
 * ring (R3-2), so the middle pixel (or, for an even ring, the one just before its middle line) is clear.
 */
function insideOf({ n, opaque: isOpaque }: Ring): Set<string> {
  const seen = new Set<string>();
  const mid = Math.floor((n - 1) / 2);
  const stack: [number, number][] = [[mid, mid]];
  while (stack.length > 0) {
    const [x, y] = stack.pop() as [number, number];
    if (x < 0 || y < 0 || x >= n || y >= n || seen.has(`${x},${y}`) || isOpaque(x, y)) continue;
    seen.add(`${x},${y}`);
    stack.push([x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]);
  }
  return seen;
}

/**
 * The clear pixels that are neither outside the ring nor in its inside: each is walled in by opaque pixels on all four
 * sides, between the ring's outline and its lit line. Every ring inks them (`fillGaps`), so there are none.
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

/** A set of pixels less another. */
const without = (all: Set<string>, cut: Set<string>) => new Set([...all].filter((p) => !cut.has(p)));

/**
 * The art pixels a clip path lets through, from its pixel-row rectangles (fractions of the label box, `side` across),
 * under the even-odd rule the `<path>` is drawn with (R3-2): a pixel covered by two rectangles is covered an even
 * number of times, so the hole's rows cut the interior's run. With `nonzero` every rectangle paints, the hole included.
 */
function visible(path: string, side = SIZE, rule: "evenodd" | "nonzero" = "evenodd"): Set<string> {
  const pixels = new Set<string>();
  for (const m of path.matchAll(/M([\d.]+) ([\d.]+)H([\d.]+)V([\d.]+)H[\d.]+Z/g)) {
    const [x0, y0, x1, y1] = [m[1], m[2], m[3], m[4]].map((n) => Math.round(Number(n) * side)) as [
      number,
      number,
      number,
      number,
    ];
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        const key = `${x},${y}`;
        if (rule === "evenodd" && pixels.has(key)) pixels.delete(key);
        else pixels.add(key);
      }
    }
  }
  return pixels;
}

/** How many rectangles a path holds: one per art pixel row of the interior, then one per row of the hole. */
const rectangles = (path: string) => [...path.matchAll(/M[\d.]+ [\d.]+H[\d.]+V[\d.]+H[\d.]+Z/g)].length;

/** The pixels of a hole given as rows, "x,y" keys: each row is [y, first x, last x]. */
const holeOf = (rows: readonly (readonly [number, number, number])[]): Set<string> =>
  new Set(rows.flatMap(([y, first, last]) => Array.from({ length: last - first + 1 }, (_, k) => `${first + k},${y}`)));

/** The spindle's silhouette in the middle of a ring `n` across: the opaque pixels of the built `spindle` sprite (5 x 5). */
function spindleAt(n: number): Set<string> {
  const side = spindleSheet.width;
  const at = Math.floor((n - side) / 2);
  const pixels = new Set<string>();
  for (let y = 0; y < side; y++) {
    for (let x = 0; x < side; x++) {
      if (spindleSheet.data[(y * spindleSheet.width + x) * 4 + 3] !== 0) pixels.add(`${at + x},${at + y}`);
    }
  }
  return pixels;
}

/**
 * The silhouette of the hole in a ring `n` across whose hole is `d` wide (R3-2), pinned from the shapes the caps had: 5
 * is the spindle sprite itself, and 3 and 4 are the discs of that diameter (a plus, and 2, 4, 4, 2 columns), in the
 * middle of the ring, first row `(n - d) / 2`.
 */
function silhouette(n: number, d: 3 | 4 | 5): Set<string> {
  if (d === 5) return spindleAt(n);
  const m = (n - d) / 2;
  const rows = d === 4 ? [[1, 2], [0, 3], [0, 3], [1, 2]] : [[1, 1], [0, 2], [1, 1]];
  return holeOf(rows.map(([first, last], k) => [m + k, m + (first as number), m + (last as number)] as const));
}

/** The holes of the two squashed frames of the 39 px ring (4 and 2 columns, 5 rows: rows 17 to 21), from the squashed caps. */
const SQUASHED_HOLES = [
  holeOf([[17, 18, 19], [18, 17, 20], [19, 17, 20], [20, 17, 20], [21, 18, 19]]),
  holeOf([[17, 18, 19], [18, 18, 19], [19, 18, 19], [20, 18, 19], [21, 18, 19]]),
] as const;

/** The hole of a frame of the `label-ring` sheet. */
const frameHole = (frame: Frame): Set<string> => (frame === 0 ? spindleAt(SIZE) : SQUASHED_HOLES[frame - 1]!);

describe("the built sprites", () => {
  it("hold the three frames the clip is read from, and no ring has a cap: the middle of each is clear (R3-2)", () => {
    expect(sheet.width).toBe(FRAMES.length * SIZE);
    for (const frame of FRAMES) expect(opaque(frame, 19, 19), `frame ${frame} middle`).toBe(false);
    for (const size of DISC_SIZES) {
      const mid = Math.floor((labelSize(size) - 1) / 2);
      expect(sizeRing(size).opaque(mid, mid), `size ${size}`).toBe(false);
    }
  });

  it("hold the spindle as a 5 x 5 sprite of 21 pixels, which is the hole of the record's own ring", () => {
    expect([spindleSheet.width, spindleSheet.height]).toEqual([5, 5]);
    expect(spindleAt(SIZE).size).toBe(21);
    for (const p of spindleAt(SIZE)) expect(opaque(0, ...(p.split(",").map(Number) as [number, number])), p).toBe(false);
  });
});

describe("the centre label clip of the full ring (R3-2)", () => {
  it("is the interior of the ring less the spindle's silhouette: the hole is cut, as extra rectangles, by the even-odd rule", () => {
    const path = labelClipPath();
    expect(visible(path)).toEqual(without(inside(0), spindleAt(SIZE)));
    // The rows of the interior, then the five rows of the hole.
    const interior = new Set([...inside(0)].map((p) => p.split(",")[1])).size;
    expect(rectangles(path)).toBe(interior + 5);
    // Under the non-zero rule every rectangle is painted, the hole included: that is why the path is drawn evenodd.
    expect(visible(path, SIZE, "nonzero")).toEqual(inside(0));
    expect(labelClipPath(0)).toBe(path);
  });

  it("the clip's hole is exactly the spindle's silhouette: 21 pixels, rows 17 to 21 of the 39 px label", () => {
    const hole = without(inside(0), visible(labelClipPath()));
    expect(hole).toEqual(spindleAt(SIZE));
    expect(hole.size).toBe(21);
    expect([...hole].map((p) => Number(p.split(",")[1])).sort((a, b) => a - b)).toEqual([
      17, 17, 17, 18, 18, 18, 18, 18, 19, 19, 19, 19, 19, 20, 20, 20, 20, 20, 21, 21, 21,
    ]);
  });

  it("has no clear walled-in pixel left in the ring: the diagonal gaps are inked, so the clip is the whole interior", () => {
    expect(gaps(0)).toEqual([]);
    expect(inside(0).size).toBeGreaterThan(900);
  });

  it("shows the unclipped label past the full ring at the corners", () => {
    const escaped = [...covered(buildArchetype("rings", ["#aa3333", "#3333aa", "#33aa33"], mulberry32(1)), 1, 0)].filter(
      (p) => outside(0).has(p),
    );
    expect(escaped.length).toBeGreaterThanOrEqual(8);
  });

  it("is pinned by its length and SHA-256 per frame, so a change of the recipe is noticed", () => {
    const hash = (frame: number) => createHash("sha256").update(labelClipPath(frame)).digest("hex");
    expect([0, 1, 2].map((frame) => labelClipPath(frame).length)).toEqual([1830, 1826, 1836]);
    expect([0, 1, 2].map(hash)).toEqual([
      "1e3934f3178dc3176b89a1f3832bae554e0e91e9c20d7e0871663115b169e482",
      "06a52d01306b8bf951ad75a954ed21c6982d1cd3e0342e761969897223330e6b",
      "bf3ea0f53783297d67e900b1657a23e9cc164ad94474887583979ab979aea349",
    ]);
    expect([...LABEL_CLIP_IDS]).toEqual(["elepe-label-clip", "elepe-label-clip-70", "elepe-label-clip-35"]);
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

  it("the squashed holes are 4 and 2 columns wide and 5 rows tall, the silhouettes of today's squashed caps", () => {
    for (const frame of [1, 2] as const) {
      const hole = without(inside(frame), visible(labelClipPaths[frame] as string));
      expect(hole).toEqual(SQUASHED_HOLES[frame - 1]);
      const columns = new Set([...hole].map((p) => p.split(",")[0]));
      expect(columns.size).toBe(frame === 1 ? 4 : 2);
    }
    expect(SQUASHED_HOLES[0].size).toBe(16);
    expect(SQUASHED_HOLES[1].size).toBe(10);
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
  it("equals the interior of that frame of the label-ring sheet less the hole, at every row", () => {
    const [region, hole] = [inside(frame), frameHole(frame)];
    const clip = visible(labelClipPath(frame));
    for (let y = 0; y < SIZE; y++) {
      const row = [...Array(SIZE).keys()].filter((x) => clip.has(`${x},${y}`));
      const want = [...Array(SIZE).keys()].filter((x) => region.has(`${x},${y}`) && !hole.has(`${x},${y}`));
      expect([y, row], `row ${y}`).toEqual([y, want]);
    }
  });

  it("lets through no opaque pixel of its frame: the ring is closed and the hole is clear", () => {
    const clip = visible(labelClipPath(frame));
    expect(clip.size).toBeGreaterThan([900, 500, 200][frame] as number);
    for (const p of clip) {
      const [x, y] = p.split(",").map(Number) as [number, number];
      expect([p, opaque(frame, x, y)]).toEqual([p, false]);
    }
  });

  it("lets no pixel of the clear outside through, and none of the walled-in gaps", () => {
    const [out, walled] = [outside(frame), new Set(gaps(frame))];
    expect(out.size).toBeGreaterThan(0);
    for (const p of visible(labelClipPath(frame))) {
      expect([p, out.has(p), walled.has(p)]).toEqual([p, false, false]);
    }
  });

  it("reaches no corner of the cell", () => {
    for (const p of visible(labelClipPath(frame))) {
      const [x, y] = p.split(",").map(Number) as [number, number];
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

/** The angles the platter can stop on while the label is drawn: every 15 degrees of a full turn. */
const TURNS = Array.from({ length: 24 }, (_, step) => step * 15);

/** The round designs, scanned with their wear (R4-4): the other designs have the same grains over the same full disc. */
const ROUND = ["rim", "rings", "mono"] as const;

/**
 * The shapes `labelFor` gives a round design, its wear included: the label of the first album id whose palette
 * (the kind each design is chosen for) gives that design.
 */
function wornLabel(name: (typeof ROUND)[number]): Shape[] {
  const palettes: Record<(typeof ROUND)[number], Palette> = {
    rim: { colors: ["#aa3333", "#3333aa"], monochrome: false, families: 1 },
    rings: { colors: ["#aa3333", "#3333aa", "#33aa33"], monochrome: false, families: 3 },
    mono: { colors: ["#aa3333", "#661111"], monochrome: true, families: 1 },
  };
  for (let i = 0; i < 500; i++) {
    const label = labelFor(`worn-${i}`, palettes[name]);
    if (label.archetype !== name) continue;
    const grains = label.wear.flatMap(({ fill, grains: list }) =>
      list.map(({ x, y, r }): Shape => ({ type: "circle", cx: x, cy: y, r, fill })),
    );
    return [...label.shapes, ...grains];
  }
  throw new Error(`no album id has a ${name} label`);
}

describe.each(FRAMES)("a pixel scan of every album label at frame %i, every 15 degrees of its turn (R2-1, R3-2)", (frame) => {
  const colours = ["#aa3333", "#3333aa", "#33aa33"];
  const factor = FACTORS[frame];
  // The factor and the shift the scene writes for this frame's width (100, 70 or 35 %).
  const width = ([100, 70, 35] as const)[frame];
  const shift = labelShift(width);
  const [out, walled, hole, clip] = [outside(frame), new Set(gaps(frame)), frameHole(frame), visible(labelClipPath(frame))];

  it.each(ARCHETYPES)("leaves no %s label pixel outside the ring, on a gap or in the hole", (name) => {
    for (const seed of [1, 2]) {
      const shapes = buildArchetype(name, colours, mulberry32(seed));
      for (const turn of TURNS) {
        const shown = [...covered(shapes, factor, shift, SIZE, turn, clip)];
        expect(shown.length, `seed ${seed}, turn ${turn}`).toBeGreaterThan(frame === 0 ? 100 : 40);
        expect(shown.filter((p) => out.has(p)), `seed ${seed}, turn ${turn}`).toEqual([]);
        expect(shown.filter((p) => walled.has(p)), `seed ${seed}, turn ${turn}`).toEqual([]);
        expect(shown.filter((p) => hole.has(p)), `seed ${seed}, turn ${turn}`).toEqual([]);
      }
    }
  });

  // The wear of 5.73e: the shapes of labelFor, grains included, for each round design. Written as a pin: the clip
  // cuts any vector shape, so it was expected to hold on the first run, and it does.
  it.each(ROUND)("leaves no worn %s label pixel outside the ring, on a gap or in the hole", (name) => {
    const shapes = wornLabel(name);
    expect(shapes.length).toBeGreaterThan(buildArchetype(name, colours, mulberry32(1)).length + 3);
    for (const turn of TURNS) {
      const shown = [...covered(shapes, factor, shift, SIZE, turn, clip)];
      expect(shown.length, `turn ${turn}`).toBeGreaterThan(frame === 0 ? 100 : 40);
      expect(shown.filter((p) => out.has(p)), `turn ${turn}`).toEqual([]);
      expect(shown.filter((p) => walled.has(p)), `turn ${turn}`).toEqual([]);
      expect(shown.filter((p) => hole.has(p)), `turn ${turn}`).toEqual([]);
    }
  });

  it("would show the label in the hole without the even-odd rule, so the scan can fail", () => {
    const plain = visible(labelClipPath(frame), SIZE, "nonzero");
    const shapes = buildArchetype("rings", colours, mulberry32(1));
    expect([...covered(shapes, factor, shift, SIZE, 0, plain)].filter((p) => hole.has(p)).length).toBeGreaterThan(0);
  });
});

describe("one clip per flight size (5.69e, twelve sizes at 5.72b)", () => {
  const SIZES = [...DISC_SIZES];

  it("has one id per size, in the table's order, none of them the flip's", () => {
    expect(SIZE_CLIP_IDS).toHaveLength(12);
    expect(SIZE_CLIP_IDS).toHaveLength(SIZES.length);
    expect(new Set(SIZE_CLIP_IDS).size).toBe(SIZES.length);
    for (const id of SIZE_CLIP_IDS) expect(LABEL_CLIP_IDS).not.toContain(id);
    expect(new Set([...SIZE_CLIP_IDS, ...LABEL_CLIP_IDS]).size).toBe(SIZES.length + LABEL_CLIP_IDS.length);
  });

  it("is a clip of its own for each label size, none narrower than the one before", () => {
    const paths = SIZES.map((size) => sizeClipPath(size));
    // Sizes that share a label size (82 and 84, 91 and 95, 108 and 112) share a ring and a hole, so one path.
    expect(new Set(paths).size).toBe(new Set(SIZES.map(labelSize)).size);
    expect(new Set(paths).size).toBe(9);
    const widest = SIZES.map((size, k) => {
      const columns = [...visible(paths[k] as string, labelSize(size))].map((p) => Number(p.split(",")[0]));
      return Math.max(...columns) - Math.min(...columns) + 1;
    });
    expect(widest).toEqual([...widest].sort((a, b) => a - b));
  });

  it("has none for a size that is not one of the twelve: the record's clip is labelClipPath(0)", () => {
    for (const size of [RECORD_SIZE, 85, 90, 122, 0, 82.5]) expect(() => sizeClipPath(size), `size ${size}`).toThrow(RangeError);
  });
});

describe("the hole of every clip is the spindle's silhouette at the 13 sizes (R3-2)", () => {
  it.each([...DISC_SIZES, RECORD_SIZE])(
    "at size %i the hole is `holeSize` wide, in the middle of the ring, and clear in the ring and the disc",
    (size) => {
      const n = labelSize(size);
      const d = holeSize(size) as 3 | 4 | 5;
      const [path, ring] = size === RECORD_SIZE ? [labelClipPath(0), frameRing(0)] : [sizeClipPath(size), sizeRing(size)];
      const hole = silhouette(n, d);
      // The clip: the whole interior, less exactly the hole.
      const region = insideOf(ring);
      expect(visible(path, n)).toEqual(without(region, hole));
      expect(without(region, visible(path, n))).toEqual(hole);
      expect(visible(path, n, "nonzero")).toEqual(region);
      // No label, ring or disc pixel can fall in it: the ring and the disc are clear there.
      for (const p of hole) {
        const [x, y] = p.split(",").map(Number) as [number, number];
        expect([p, "ring", ring.opaque(x, y)]).toEqual([p, "ring", false]);
        expect([p, "disc", discOpaque(size, x, y)]).toEqual([p, "disc", false]);
      }
    },
  );

  it("is the diameters 4 at 82 and 84, 3 at 87 to 99, 4 at 104 to 120 and 5 at 123 and 125", () => {
    expect([...DISC_SIZES, RECORD_SIZE].map(holeSize)).toEqual([4, 4, 3, 3, 3, 3, 4, 4, 4, 4, 4, 5, 5]);
  });
});

describe.each([...DISC_SIZES])("the label clip of the flight size %i (5.69e, 5.72b)", (size) => {
  const ring = sizeRing(size);
  const n = labelSize(size);
  const hole = silhouette(n, holeSize(size) as 3 | 4 | 5);

  it("equals the interior of that size's ring frame less the hole at every row", () => {
    const region = insideOf(ring);
    const clip = visible(sizeClipPath(size), n);
    for (let y = 0; y < n; y++) {
      const row = [...Array(n).keys()].filter((x) => clip.has(`${x},${y}`));
      const want = [...Array(n).keys()].filter((x) => region.has(`${x},${y}`) && !hole.has(`${x},${y}`));
      expect([y, row], `row ${y}`).toEqual([y, want]);
    }
  });

  it("is exactly the 4-connected interior less the hole: no clear pixel the ring walls in or leaves outside is let through", () => {
    const clip = visible(sizeClipPath(size), n);
    for (const p of clip) {
      const [x, y] = p.split(",").map(Number) as [number, number];
      expect([p, ring.opaque(x, y)], `${p} is opaque and clipped in`).toEqual([p, false]);
    }
    const [out, walled] = [outsideOf(ring), new Set(gapsOf(ring))];
    expect(out.size).toBeGreaterThan(0);
    // The flight rings have their diagonal gaps inked (the sheet's `fillGaps`), so no walled-in pixel is left.
    expect(walled.size).toBe(0);
    for (const p of clip) expect([p, out.has(p)]).toEqual([p, false]);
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

describe("a pixel scan of every album label at every flight size, every 15 degrees of its turn (5.69e, R3-2)", () => {
  const colours = ["#aa3333", "#3333aa", "#33aa33"];

  describe.each([...DISC_SIZES])("at size %i", (size) => {
    const ring = sizeRing(size);
    const n = labelSize(size);
    const hole = silhouette(n, holeSize(size) as 3 | 4 | 5);
    const [out, walled, clip] = [outsideOf(ring), new Set(gapsOf(ring)), visible(sizeClipPath(size), n)];

    it("would show the unclipped label past the ring at the corners, so the scan can fail", () => {
      const label = covered(buildArchetype("rings", colours, mulberry32(1)), 1, 0, n);
      expect([...label].filter((p) => out.has(p)).length).toBeGreaterThanOrEqual(4);
    });

    it.each(ROUND)("leaves no worn %s label pixel outside the ring or in the hole (the wear of 5.73e)", (name) => {
      const shapes = wornLabel(name);
      expect(shapes.length).toBeGreaterThan(buildArchetype(name, colours, mulberry32(1)).length + 3);
      for (const turn of TURNS) {
        const shown = [...covered(shapes, 1, 0, n, turn, clip)];
        expect(shown.length, `turn ${turn}`).toBeGreaterThan(size < 90 ? 15 : 25);
        expect(shown.filter((p) => out.has(p)), `turn ${turn}`).toEqual([]);
        expect(shown.filter((p) => walled.has(p)), `turn ${turn}`).toEqual([]);
        expect(shown.filter((p) => hole.has(p)), `turn ${turn}`).toEqual([]);
      }
    });

    it.each(ARCHETYPES)("leaves no %s label pixel outside the ring or in the hole", (name) => {
      for (const seed of [1, 2]) {
        const shapes = buildArchetype(name, colours, mulberry32(seed));
        for (const turn of TURNS) {
          const shown = [...covered(shapes, 1, 0, n, turn, clip)];
          expect(shown.length, `seed ${seed}, turn ${turn}`).toBeGreaterThan(size < 90 ? 15 : 25);
          expect(shown.filter((p) => out.has(p)), `seed ${seed}, turn ${turn}`).toEqual([]);
          expect(shown.filter((p) => walled.has(p)), `seed ${seed}, turn ${turn}`).toEqual([]);
          expect(shown.filter((p) => hole.has(p)), `seed ${seed}, turn ${turn}`).toEqual([]);
        }
      }
    });
  });
});
