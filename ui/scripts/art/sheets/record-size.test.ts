// @vitest-environment node
import { describe, expect, it } from "vitest";

import { bayCover } from "../../../src/features/turntable/scene/layout";
import { CLEAR, INK, MIST, SAGE, SHADE, circlePoints, findOrphans } from "../draw.mjs";
import label, { drawRing } from "./label-ring.mjs";
import record, { drawDisc } from "./record.mjs";
import recordSize, { DISC_SIZES, RECORD_SIZE_FRAMES, labelSize } from "./record-size.mjs";
import { itIsASheet, layout } from "./testkit";

const SIZE = 125;
const MID = 62;
const TONES = [INK, SHADE, SAGE, MIST];
const canvas = recordSize.draw(layout);
const recordCanvas = record.draw(layout);
const labelCanvas = label.draw(layout);

type Strip = { width: number; height: number; px: Uint8Array };
type Frame = number[][];

/** The `w` x `h` frame `index` of a strip as rows of tones (CLEAR for transparent). */
function rows(strip: Strip, index: number, w = SIZE, h = SIZE): Frame {
  return Array.from({ length: h }, (_, y) => Array.from({ length: w }, (_v, x) => strip.px[y * strip.width + index * w + x]!));
}
const disc = (k: number) => rows(canvas, RECORD_SIZE_FRAMES.disc + k);
const ring = (k: number) => rows(canvas, RECORD_SIZE_FRAMES.ring + k);
const asCanvas = (frame: Frame) => ({ width: SIZE, height: SIZE, px: Uint8Array.from(frame.flat()) });

/** The first column and row of a disc of `size` in its cell: an even size sits on the middle of two columns, as the flip bodies do. */
const left = (size: number) => Math.floor((SIZE - size) / 2);
/** The pixel the disc and its ring are centred on: 62 for an odd size, 61.5 for an even one. */
const centre = (size: number) => left(size) + (size - 1) / 2;

const opaque = (frame: Frame) => frame.flatMap((row, y) => row.flatMap((v, x) => (v === CLEAR ? [] : [[x, y] as const])));
const mirrored = (frame: Frame) => frame.map((row) => [...row].reverse());
const key = (x: number, y: number) => `${x},${y}`;

/**
 * The pixels of a round shape `d` across on `mid`, written out independently of the generator: the midpoint
 * circle for an odd diameter, and for an even one the pixels whose centres lie within half the diameter.
 */
function circleSet(mid: number, d: number): Set<string> {
  const found = new Set<string>();
  if (d % 2 === 1) {
    const reach = new Map<number, number>();
    for (const [dx, dy] of circlePoints((d - 1) / 2)) reach.set(dy, Math.max(reach.get(dy) ?? 0, dx));
    for (const [dy, half] of reach) for (let dx = -half; dx <= half; dx++) found.add(key(mid + dx, mid + dy));
    return found;
  }
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) if ((x - mid) ** 2 + (y - mid) ** 2 <= (d / 2) ** 2) found.add(key(x, y));
  return found;
}

/**
 * Pillow's `resize((d, d), NEAREST)` of the record's 125 x 125 sprite, written out independently of the
 * generator: output pixel (i, j) reads source pixel (floor((i + 0.5) x 125 / d), floor((j + 0.5) x 125 / d)).
 * It is what the prototype drew for a disc in flight, and what the generated discs must NOT equal.
 */
function pillowNearest(source: Frame, d: number): Frame {
  return Array.from({ length: d }, (_, j) =>
    Array.from({ length: d }, (_v, i) => source[Math.floor(((j + 0.5) * SIZE) / d)]![Math.floor(((i + 0.5) * SIZE) / d)]!),
  );
}

const crop = (frame: Frame, at: number, d: number) => frame.slice(at, at + d).map((row) => row.slice(at, at + d));

/** The clear pixels 4-connected to a start pixel. */
function flood(frame: Frame, start: [number, number]) {
  const seen = new Set<string>();
  const stack = [start];
  while (stack.length > 0) {
    const [x, y] = stack.pop() as [number, number];
    if (x < 0 || y < 0 || x >= SIZE || y >= SIZE || seen.has(key(x, y)) || frame[y]![x] !== CLEAR) continue;
    seen.add(key(x, y));
    stack.push([x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]);
  }
  return seen;
}

/** The clear pixels a flood from the corner never reaches: what the shape encloses. */
const enclosed = (frame: Frame) => {
  const outside = flood(frame, [0, 0]);
  return frame.flatMap((row, y) => row.flatMap((v, x) => (v === CLEAR && !outside.has(key(x, y)) ? [[x, y] as const] : [])));
};
const boxOf = (points: ReadonlyArray<readonly [number, number]>) => {
  const [xs, ys] = [points.map(([x]) => x), points.map(([, y]) => y)];
  return { x: [Math.min(...xs), Math.max(...xs)], y: [Math.min(...ys), Math.max(...ys)] };
};

/** The SHADE pixels of the sheen of a disc, as offsets from its middle: off the rim and out of the hole. */
function sheenPixels(frame: Frame, size: number) {
  const mid = centre(size);
  const found: Array<[number, number]> = [];
  frame.forEach((row, y) =>
    row.forEach((v, x) => {
      const distance = Math.hypot(x - mid, y - mid);
      if (v === SHADE && distance > (24 * size) / SIZE - 1.5 && distance < (56 * size) / SIZE + 1.5 && distance < size / 2 - 2) found.push([x - mid, y - mid]);
    }),
  );
  return found;
}

/** The two sheen wedges lie around -40 degrees (y down) and its opposite, 15 degrees to either side. */
const inWedge = (dx: number, dy: number) => {
  const angle = (Math.atan2(dy, dx) * 180) / Math.PI;
  const off = (a: number) => Math.abs(((angle - a + 540) % 360) - 180);
  return off(-40) <= 15.5 || off(140) <= 15.5;
};

const recordRows = rows(recordCanvas, 0);

describe("record-size sheet", () => {
  itIsASheet(recordSize, {
    count: 24,
    frame: { w: SIZE, h: SIZE },
    anchor: { x: MID, y: MID },
    hash: "31771b070d00013aa8210c6d4404dc797b7c9ae726aaf21d24b7ad49e0f30370",
  });

  it("has 24 frames of 125 x 125 anchored on the record's middle: twelve discs, then their twelve rings", () => {
    expect([canvas.width, canvas.height]).toEqual([24 * SIZE, SIZE]);
    expect(RECORD_SIZE_FRAMES).toEqual({ disc: 0, ring: 12 });
    for (let k = 0; k < 12; k++) {
      expect([k, opaque(disc(k)).length > 0, opaque(ring(k)).length > 0]).toEqual([k, true, true]);
      // a disc fills most of its cell, a ring only the label's middle of it
      expect(opaque(disc(k)).length).toBeGreaterThan(opaque(ring(k)).length * 5);
    }
  });

  it("the twelve sizes are DISC_SIZES, the first equals the bay cover's width and none is 125; their label sizes are 26 to 39", () => {
    const smooth = (t: number) => t * t * (3 - 2 * t);
    const formula = (i: number) => 82 + 43 * smooth(i / 14);
    expect(DISC_SIZES).toEqual([82, 84, 87, 91, 95, 99, 104, 108, 112, 116, 120, 123]);
    // the growth is 82 + 43 x smoothstep(i / 14) at i = 2 to 12, rounded; tick 1 holds 82, within a pixel of the formula (83 and 124 are dropped on
    // purpose: their label rings, 25 and 38, would sit between neighbours of 26 and 39, so the label would shrink for one tick while the disc grows)
    expect(DISC_SIZES.slice(1)).toEqual([2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((i) => Math.round(formula(i))));
    expect(Math.abs(DISC_SIZES[0]! - formula(1))).toBeLessThan(1);
    expect(DISC_SIZES).not.toContain(125);
    expect([...DISC_SIZES].sort((a, b) => a - b)).toEqual(DISC_SIZES);
    // the sleeve's size is the bay's width less the bay inset of 4 on each side, which is what the UI's `bayCover` is
    expect(DISC_SIZES[0]).toBe(bayCover.w);
    expect(DISC_SIZES[0]).toBe(layout.layers.bay.w - 2 * 4);
    // the label sizes never shrink, and the last disc holds the record's own label
    expect(DISC_SIZES.map(labelSize)).toEqual([26, 26, 27, 29, 29, 31, 32, 34, 34, 36, 38, 39]);
    expect(DISC_SIZES.map(labelSize)).toEqual([...DISC_SIZES.map(labelSize)].sort((a, b) => a - b));
  });

  it("sizes the label's hole in the record's proportion, within a pixel of 39 x size / 125, with the size's parity", () => {
    for (const size of [...DISC_SIZES, 125]) {
      expect(Math.abs(labelSize(size) - (39 * size) / 125)).toBeLessThanOrEqual(1);
      expect(labelSize(size) % 2).toBe(size % 2);
    }
    expect(labelSize(125)).toBe(layout.layers.label.w);
  });

  describe("a disc is drawn by the record recipe at its diameter, not resampled from the record", () => {
    it("is the record recipe at 125: the recipe at 125 equals the `record` frame pixel for pixel", () => {
      expect(Array.from(drawDisc(SIZE, 125, layout.layers.label.w).px)).toEqual(Array.from(recordCanvas.px));
    });

    it.each(DISC_SIZES)("a disc of %s is one closed pixel circle on its middle, its rows following the midpoint circle of its diameter", (size) => {
      const k = DISC_SIZES.indexOf(size);
      const frame = disc(k);
      const mid = centre(size);
      const body = new Set(opaque(frame).map(([x, y]) => key(x, y)));
      // the disc's circle less the label's hole, and nothing else
      const whole = circleSet(mid, size);
      const hole = circleSet(mid, labelSize(size));
      expect(Array.from(body).sort()).toEqual(Array.from(whole).filter((p) => !hole.has(p)).sort());
      const { x, y } = boxOf(opaque(frame));
      expect([x, y]).toEqual([[left(size), left(size) + size - 1], [left(size), left(size) + size - 1]]);
      // closed: a flood from the corner never reaches the hole, and the four corners of the cell are clear
      expect(enclosed(frame).length).toBe(hole.size);
      expect([frame[0]![0], frame[0]![SIZE - 1], frame[SIZE - 1]![0], frame[SIZE - 1]![SIZE - 1]]).toEqual([CLEAR, CLEAR, CLEAR, CLEAR]);
      for (const tone of TONES) expect([size, tone, findOrphans(asCanvas(frame), tone)]).toEqual([size, tone, []]);
    });

    it.each(DISC_SIZES)("a disc of %s is not the nearest-column downscale of the record: the rim's pixel steps differ", (size) => {
      const real = crop(disc(DISC_SIZES.indexOf(size)), left(size), size);
      const shortcut = pillowNearest(recordRows, size);
      expect(real).not.toEqual(shortcut);
      // the shortcut keeps the sprite's steps resampled: some row's first opaque pixel is not where the midpoint circle puts it
      const firsts = (frame: Frame) => frame.map((row) => row.findIndex((v) => v !== CLEAR));
      const [a, b] = [firsts(real), firsts(shortcut)];
      expect([size, a.filter((v, j) => v !== b[j]).length]).not.toEqual([size, 0]);
      // and the generated disc differs in the body too: the sheen is drawn at this size, not thinned
      const resized = shortcut.flat();
      const differing = real.flat().filter((v, i) => v !== resized[i]).length;
      expect(differing).toBeGreaterThan(size);
    });

    it.each(DISC_SIZES)("a disc of %s has its label's hole clear, centred on the disc and labelSize wide, with no label pixel", (size) => {
      const frame = disc(DISC_SIZES.indexOf(size));
      const mid = centre(size);
      const hole = enclosed(frame);
      const { x, y } = boxOf(hole);
      expect([x[1]! - x[0]! + 1, y[1]! - y[0]! + 1]).toEqual([labelSize(size), labelSize(size)]);
      expect([(x[0]! + x[1]!) / 2, (y[0]! + y[1]!) / 2]).toEqual([mid, mid]);
      expect(new Set(hole.map(([px, py]) => key(px, py)))).toEqual(circleSet(mid, labelSize(size)));
    });

    it("lights only the upper left of the rim and keeps the sheen wedges at their angles, scaled to the size", () => {
      DISC_SIZES.forEach((size, k) => {
        const frame = disc(k);
        const mid = centre(size);
        const lit = opaque(frame).filter(([x, y]) => frame[y]![x] === SAGE);
        expect([size, lit.length > 0]).toEqual([size, true]);
        for (const [x, y] of lit) {
          expect([size, x + y < 2 * mid]).toEqual([size, true]);
          // the lit pixels are the rim's: no deeper than 2 pixels from the outline
          expect(Math.hypot(x - mid, y - mid)).toBeGreaterThan(size / 2 - 2.5);
        }
        const sheen = sheenPixels(frame, size);
        expect([size, sheen.length > 0]).toEqual([size, true]);
        for (const [dx, dy] of sheen) expect([size, dx, dy, inWedge(dx, dy)]).toEqual([size, dx, dy, true]);
        expect([size, sheen.some(([dx, dy]) => dx > 0 && dy < 0), sheen.some(([dx, dy]) => dx < 0 && dy > 0)]).toEqual([size, true, true]);
        // the same picture after half a turn
        for (const [dx, dy] of sheen) expect([size, dx, dy, frame[mid - dy]![mid - dx]]).toEqual([size, dx, dy, SHADE]);
      });
    });

    it("keeps the sheen a small share of the body, as on the record, and a plain dark disc elsewhere", () => {
      DISC_SIZES.forEach((size, k) => {
        const frame = disc(k);
        const mid = centre(size);
        const sheen = sheenPixels(frame, size).length;
        const share = sheen / opaque(frame).length;
        expect([size, share < 0.1, share > 0.01]).toEqual([size, true, true]);
        const body = opaque(frame).filter(([x, y]) => Math.hypot(x - mid, y - mid) > labelSize(size) / 2 + 1 && Math.hypot(x - mid, y - mid) < size / 2 - 3);
        expect([size, body.filter(([x, y]) => frame[y]![x] === INK).length / body.length > 0.9]).toEqual([size, true]);
      });
    });
  });

  describe("a ring is the label-ring recipe at the label's size", () => {
    it("is frame 0 of `label-ring` at 39, pixel for pixel: the recipe is a function of the size", () => {
      expect(Array.from(drawRing(39).px)).toEqual(rows(labelCanvas, 0, 39, 39).flat());
    });

    it.each(DISC_SIZES)("a ring for a disc of %s is one closed circle labelSize wide, on the disc's middle, with a clear hole", (size) => {
      const frame = ring(DISC_SIZES.indexOf(size));
      const mid = centre(size);
      const hole = labelSize(size);
      const { x, y } = boxOf(opaque(frame));
      expect([x[1]! - x[0]! + 1, y[1]! - y[0]! + 1]).toEqual([hole, hole]);
      expect([(x[0]! + x[1]!) / 2, (y[0]! + y[1]!) / 2]).toEqual([mid, mid]);
      // closed: the flood from the corner never reaches the hole, which is clear inside the lit ring
      const inside = enclosed(frame);
      expect(inside.length).toBeGreaterThan(0);
      for (const [px, py] of inside) expect(Math.hypot(px - mid, py - mid)).toBeLessThan(hole / 2);
      // nothing is opaque inside the lit ring: the label is not in the sheet and the spindle is its own layer
      expect([size, opaque(frame).filter(([px, py]) => Math.hypot(px - mid, py - mid) < hole / 2 - 3.5)]).toEqual([size, []]);
    });

    it("no ring has a cap: the interior of the twelve rings is clear, its middle included", () => {
      DISC_SIZES.forEach((size, k) => {
        const frame = ring(k);
        const mid = centre(size);
        const reach = Math.ceil(labelSize(size) / 2);
        // the middle 5 x 5 box (where today's cap is, parity aside) and everything inside the lit ring is clear
        const filled = opaque(frame).filter(([x, y]) => Math.abs(x - mid) < 3 && Math.abs(y - mid) < 3);
        expect([size, filled]).toEqual([size, []]);
        expect([size, frame[Math.floor(mid)]![Math.floor(mid)]]).toEqual([size, CLEAR]);
        // every opaque pixel is on the ring: the farthest from the middle is on the outline, and none is nearer than the lit ring
        const nearest = Math.min(...opaque(frame).map(([x, y]) => Math.hypot(x - mid, y - mid)));
        expect([size, nearest > reach - 3.5]).toEqual([size, true]);
      });
    });

    /** The clear pixels 4-connected to the first clear pixel right of the middle: the interior the label shows in. */
    const interior = (frame: Frame, size: number) => {
      const mid = centre(size);
      let x = Math.floor(mid);
      while (frame[Math.floor(mid)]![x] !== CLEAR) x++;
      return flood(frame, [x, Math.floor(mid)]);
    };

    it.each(DISC_SIZES)("a ring for a disc of %s has a clip that is its 4-connected interior and no disc-hole pixel left uncovered", (size) => {
      const k = DISC_SIZES.indexOf(size);
      const frame = ring(k);
      const inside = interior(frame, size);
      // every clear pixel the ring encloses is in that interior: none is cut off by a diagonal step
      expect(new Set(enclosed(frame).map(([x, y]) => key(x, y)))).toEqual(inside);
      // the ring and the clip are exactly the disc's hole: nothing of the hole is uncovered and nothing lies outside it
      const hole = new Set(enclosed(disc(k)).map(([x, y]) => key(x, y)));
      const covered = new Set([...opaque(frame).map(([x, y]) => key(x, y)), ...inside]);
      expect(covered).toEqual(hole);
    });

    it.each(DISC_SIZES)("a ring for a disc of %s is the full ring of its label size, gaps inked, placed on the disc's middle", (size) => {
      const frame = ring(DISC_SIZES.indexOf(size));
      // the full ring of `label-ring` (its diagonal gaps are painted ink there, for every size) on the same middle of the cell
      const expectedFrame = Array.from({ length: SIZE }, () => Array<number>(SIZE).fill(CLEAR));
      const full = drawRing(labelSize(size));
      const at = Math.floor((SIZE - full.width) / 2);
      full.px.forEach((v: number, i: number) => {
        if (v !== CLEAR) expectedFrame[at + Math.floor(i / full.width)]![at + (i % full.width)] = v;
      });
      expect([size, frame]).toEqual([size, expectedFrame]);
    });

    it.each(DISC_SIZES)("a ring for a disc of %s has the ink outline and the lit ring just inside it", (size) => {
      const frame = ring(DISC_SIZES.indexOf(size));
      const mid = centre(size);
      // the outline: every opaque pixel that touches the outside is ink
      const outside = flood(frame, [0, 0]);
      const outline = opaque(frame).filter(([x, y]) => [[-1, 0], [1, 0], [0, -1], [0, 1]].some(([dx, dy]) => outside.has(key(x + dx!, y + dy!))));
      expect(outline.length).toBeGreaterThan(0);
      for (const [x, y] of outline) expect([size, x, y, frame[y]![x]]).toEqual([size, x, y, INK]);
      // lit on the upper left, shaded on the lower right, all four tones present
      const of = (tone: number) => opaque(frame).filter(([x, y]) => frame[y]![x] === tone);
      for (const tone of TONES) expect([size, tone, of(tone).length > 0]).toEqual([size, tone, true]);
      for (const [x, y] of of(MIST)) expect([size, x + y < 2 * mid]).toEqual([size, true]);
      for (const [x, y] of of(SHADE)) expect([size, x + y > 2 * mid]).toEqual([size, true]);
    });
  });

  it("uses whole art pixels and only the four tones: no other index in any frame", () => {
    for (const value of new Set(canvas.px)) expect([value, [...TONES, CLEAR].includes(value)]).toEqual([value, true]);
  });

  it("is deterministic: two draws are the same pixels", () => {
    expect(Array.from(recordSize.draw(layout).px)).toEqual(Array.from(canvas.px));
  });

  it("has no frame that is the mirror image of another, and none is its own mirror image; only rings of equal label size repeat", () => {
    const frames = Array.from({ length: 24 }, (_, k) => rows(canvas, k));
    // A ring is drawn at its label's size and sits on the middle of its disc, so two discs of one label size (82 and 84 at 26,
    // 91 and 95 at 29, 108 and 112 at 34: the design's list of label sizes) have the same ring, pixel for pixel, and no other pair does.
    const labels = [...DISC_SIZES, ...DISC_SIZES].map(labelSize);
    for (let a = 0; a < 24; a++) {
      expect([a, frames[a]]).not.toEqual([a, mirrored(frames[a]!)]);
      for (let b = a + 1; b < 24; b++) {
        const twins = a >= 12 && labels[a] === labels[b];
        expect([a, b, JSON.stringify(frames[a]) === JSON.stringify(frames[b])]).toEqual([a, b, twins]);
        expect([a, b, frames[a]]).not.toEqual([a, b, mirrored(frames[b]!)]);
      }
    }
    expect(new Set(DISC_SIZES.map(labelSize)).size).toBe(9);
  });

  it("gives each disc more pixels than the one before", () => {
    const counts = DISC_SIZES.map((_, k) => opaque(disc(k)).length);
    expect([...counts].sort((a, b) => a - b)).toEqual(counts);
    expect(new Set(counts).size).toBe(12);
  });
});
