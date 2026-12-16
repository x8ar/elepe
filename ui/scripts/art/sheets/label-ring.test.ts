// @vitest-environment node
import { describe, expect, it } from "vitest";

import { CLEAR, INK, MIST, SAGE, SHADE, bevel, circlePoints, createCanvas, roundMask, strokeMask } from "../draw.mjs";
import flip, { SQUASH_WIDTHS } from "./flip.mjs";
import labelRing, { drawRing, spindleDiameter } from "./label-ring.mjs";
import { frameReader, itIsASheet, layout } from "./testkit";

const SIZE = 39;
const MID = 19;
const canvas = labelRing.draw(layout);
const { at, opaque } = frameReader(canvas, SIZE, 0);

/**
 * The ring squashed to 70 % and 35 % of the label's width (frames 1 and 2): `columns` wide, even, from
 * column `left` of its cell. The prototype's squashed label (nearest column of the record) is 28 columns
 * from 5 and 14 from 12; the squashed body of the `flip` sheet has its label hole exactly there. An even
 * width sits on the middle of columns 18 and 19, half a pixel left of the cell's own middle, as the
 * squashed bodies and rings do (61.5 on the record).
 */
const SQUASHED = [
  { frame: 1, columns: 28, left: 5 },
  { frame: 2, columns: 14, left: 12 },
] as const;

/**
 * Where today's cap sits in each frame (G3 round 3, R3-2: the caps leave the ring and become the `spindle` sheet):
 * the 5, 4 and 2 columns of its silhouette and the rows 17 to 21, recorded from the sheet before it was edited
 * (`apply-progress.md`, 5.72a).
 */
const CAPS = [
  { frame: 0, left: 17, columns: 5 },
  { frame: 1, left: 17, columns: 4 },
  { frame: 2, left: 18, columns: 2 },
] as const;
/**
 * What each frame holds OUTSIDE its cap's box, recorded from today's sheet: ink, shade, sage and mist pixels. Frame 0's ink
 * is the recorded 108 plus the 20 pixels of its diagonal steps that the full ring paints `ink` since the decision of
 * 2026-12-16 (`design.md`, R3-2), so the shade, sage and mist counts are the recorded ones.
 */
const RING_TONES = [
  { frame: 0, ink: 128, shade: 34, sage: 32, mist: 34 },
  { frame: 1, ink: 94, shade: 30, sage: 30, mist: 30 },
  { frame: 2, ink: 82, shade: 27, sage: 24, mist: 27 },
] as const;

/** Frame `index` as a grid of tones: `grid[y][x]`. */
const grid = (index: number) =>
  Array.from({ length: SIZE }, (_, y) =>
    Array.from({ length: SIZE }, (_v, x) => canvas.px[y * canvas.width + index * SIZE + x]!),
  );
const reader = (index: number) => frameReader(canvas, SIZE, index);
const opaquePixels = (index: number) => grid(index).flat().filter((v) => v !== CLEAR);

/** Whether a pixel is inside the ellipse of `columns` columns from `left` and `rows` rows from row `top`, by its centre. */
const inside = (x: number, y: number, columns: number, left: number, rows: number, top: number) =>
  ((x + 0.5 - (left + columns / 2)) / (columns / 2)) ** 2 + ((y + 0.5 - (top + rows / 2)) / (rows / 2)) ** 2 <= 1;

/** The clear pixels 4-connected to a start pixel, as "x,y" strings. */
function flood(index: number, start: [number, number]) {
  const { at: pixel } = reader(index);
  const seen = new Set<string>();
  const stack = [start];
  while (stack.length > 0) {
    const [x, y] = stack.pop() as [number, number];
    if (x < 0 || y < 0 || x >= SIZE || y >= SIZE || seen.has(`${x},${y}`) || pixel(x, y) !== CLEAR) continue;
    seen.add(`${x},${y}`);
    stack.push([x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]);
  }
  return seen;
}
/** The hole of a frame: the clear region the label sits in, from the ring's middle. */
const hole = (index: number) => flood(index, [MID, MID]);
/** Whether a pixel is inside the 5 x 5 box of rows 17 to 21 where today's cap is, for the cap of `frame`. */
const inCapBox = (frame: number, x: number, y: number) => {
  const { left, columns } = CAPS[frame]!;
  return x >= left && x < left + columns && y >= MID - 2 && y <= MID + 2;
};

describe("label-ring sheet", () => {
  itIsASheet(labelRing, {
    count: 3,
    frame: { w: SIZE, h: SIZE },
    anchor: { x: MID, y: MID },
    hash: "c7ea878c9c0925ae65ab8bdc4a06786d44f1d9c5db4d14890e7bd7f5dbb7353b",
  });

  it("has the size of the centre label layer", () => {
    expect([layout.layers.label.w, layout.layers.label.h]).toEqual([SIZE, SIZE]);
  });

  it("no ring has a cap: the interior of the three frames is clear, and nothing but the ring is opaque", () => {
    for (const { frame, ink, shade, sage, mist } of RING_TONES) {
      // the cap's box, where today's cap is, holds no pixel at all
      const box = grid(frame).flatMap((row, y) => row.flatMap((v, x) => (inCapBox(frame, x, y) ? [v] : [])));
      expect([frame, box.length, box.every((v) => v === CLEAR)]).toEqual([frame, CAPS[frame]!.columns * 5, true]);
      // and the ring is all there is: the pixels recorded outside the cap's box are every opaque pixel of the frame
      expect([frame, opaquePixels(frame).length]).toEqual([frame, ink + shade + sage + mist]);
    }
  });

  it("outside the cap a frame keeps the outline and the lit ring of today's sheet: the tone counts recorded before the caps went", () => {
    // Pin, green from the start: the counts are of the pixels OUTSIDE the cap's box, which the cap's going does not touch.
    for (const { frame, ink, shade, sage, mist } of RING_TONES) {
      const counts = [INK, SHADE, SAGE, MIST].map(
        (tone) => grid(frame).flat().filter((v, i) => v === tone && !inCapBox(frame, i % SIZE, Math.floor(i / SIZE))).length,
      );
      expect([frame, counts]).toEqual([frame, [ink, shade, sage, mist]]);
    }
  });

  it("is the recipe of a function of the size: the ring at 39 is frame 0, pixel for pixel", () => {
    const ring = drawRing(SIZE);

    expect([ring.width, ring.height]).toEqual([SIZE, SIZE]);
    expect(Array.from(ring.px)).toEqual(grid(0).flat());
  });

  it("draws a smaller ring of any parity closed, on the middle of its square, with its middle clear", () => {
    // `spindleDiameter` stays: it is the size of the hole the spindle shows through (the cap's diameter of today)
    for (const [size, spindle] of [[26, 4], [27, 3], [29, 3], [31, 3], [32, 4], [34, 4], [36, 4], [38, 4], [39, 5]] as const) {
      expect([size, spindleDiameter(size)]).toEqual([size, spindle]);
      const ring = drawRing(size);
      expect([ring.width, ring.height]).toEqual([size, size]);
      const middle = (size - 1) / 2;
      // the very edge is ink on the middle row, and the middle of the ring, a cap's place of any parity, is clear
      expect([size, ring.px[Math.floor(middle) * size]]).toEqual([size, INK]);
      expect([size, ring.px[Math.floor(middle) * size + Math.floor(middle)]]).toEqual([size, CLEAR]);
      for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
          if (Math.hypot(x - middle, y - middle) < size / 2 - 3.5) expect([size, x, y, ring.px[y * size + x]]).toEqual([size, x, y, CLEAR]);
        }
      }
    }
  });

  describe("the full ring has no clear pixel between its outline and its lit ring", () => {
    /** The clear pixels of a ring `size` across that its interior (from the middle) and its outside (from the corners) do not reach. */
    const stranded = (ring: { width: number; px: Uint8Array }) => {
      const { width: n } = ring;
      const seen = new Set<number>();
      const fill = (start: number) => {
        const stack = [start];
        while (stack.length > 0) {
          const at = stack.pop() as number;
          const [x, y] = [at % n, Math.floor(at / n)];
          if (x < 0 || y < 0 || x >= n || y >= n || seen.has(at) || ring.px[at] !== CLEAR) continue;
          seen.add(at);
          stack.push(at + 1, at - 1, at + n, at - n);
        }
      };
      [0, n - 1, (n - 1) * n, n * n - 1, Math.floor((n - 1) / 2) * n + Math.floor((n - 1) / 2)].forEach(fill);
      return Array.from(ring.px).flatMap((v, i) => (v === CLEAR && !seen.has(i) ? [i] : []));
    };
    /** The recipe's ring before its gaps are painted: outline, lit ring, nothing else. */
    const plain = (size: number) => {
      const c = createCanvas(size, size);
      const mid = (size - 1) / 2;
      strokeMask(c, roundMask(c, mid, mid, size), INK);
      bevel(c, roundMask(c, mid, mid, size - 2), { light: MIST, dark: SHADE, mid: SAGE, centre: [mid, mid] });
      return c;
    };
    // The single pixels the diagonal steps of the circle leave between the outline and the lit ring, by label size.
    const GAPS = [[26, 20], [27, 8], [29, 16], [31, 0], [32, 8], [34, 4], [36, 8], [38, 0], [39, 20]] as const;

    it.each(GAPS)("at %s the gap pixels are painted ink (%s of them) and nothing else changes", (size, gaps) => {
      const bare = plain(size);
      const ring = drawRing(size);
      // the recipe alone strands exactly these pixels, so the pin is not vacuous at the sizes that have none
      expect([size, stranded(bare).length]).toEqual([size, gaps]);
      expect([size, stranded(ring)]).toEqual([size, []]);
      const changed = Array.from(ring.px).flatMap((v, i) => (v !== bare.px[i] ? [i] : []));
      expect([size, changed.length]).toEqual([size, gaps]);
      for (const i of changed) expect([size, i, ring.px[i]]).toEqual([size, i, INK]);
    });

    it("frame 0 of the sheet is the full ring at 39: no stranded pixel and 20 more ink pixels than the recipe's outline holds", () => {
      const frame = { width: SIZE, px: Uint8Array.from(grid(0).flat()) };
      expect(stranded(frame)).toEqual([]);
      expect(Array.from(frame.px).filter((v) => v === INK)).toHaveLength(128);
    });

    it("the squashed frames have no such gap to fill: they are unchanged by it", () => {
      for (const index of [1, 2]) expect([index, stranded({ width: SIZE, px: Uint8Array.from(grid(index).flat()) })]).toEqual([index, []]);
    });
  });

  it("draws a hard ink outline on the edge of the label", () => {
    expect([at(0, MID), at(38, MID), at(MID, 0), at(MID, 38)]).toEqual([INK, INK, INK, INK]);
    for (const [dx, dy] of circlePoints(19)) {
      expect([dx, dy, at(MID + dx!, MID + dy!)]).toEqual([dx, dy, INK]);
    }
  });

  it("lights the ring inside the outline from the upper left", () => {
    expect([at(1, MID), at(MID, 1)]).toEqual([MIST, MIST]);
    expect([at(37, MID), at(MID, 37)]).toEqual([SHADE, SHADE]);
  });

  it("leaves the inside clear so that the cover shows, and the corners clear", () => {
    expect([at(10, MID), at(MID, 10), at(MID + 8, MID + 8), at(0, 0), at(38, 38)]).toEqual(
      Array(5).fill(CLEAR),
    );
  });

  it("has nothing in the middle: the spindle is its own fixed layer (G3 round 3, R3-2)", () => {
    // where today's cap is (5 x 5), and its four tips: all clear
    expect([at(MID, MID), at(MID - 2, MID), at(MID, MID - 2), at(MID + 2, MID), at(MID, MID + 2)]).toEqual(Array(5).fill(CLEAR));
    expect(spindleDiameter(SIZE)).toBe(5);
  });

  it("covers the same pixels left to right and top to bottom", () => {
    const found = new Set(opaque());
    expect(found.size).toBeGreaterThan(100);
    for (const p of found) {
      const [x, y] = p.split(",").map(Number) as [number, number];
      expect([p, found.has(`${38 - x},${y}`), found.has(`${x},${38 - y}`)]).toEqual([p, true, true]);
    }
  });

  it("has no frame for the edge: three frames, the ring at 100, 70 and 35 %", () => {
    expect(labelRing.count).toBe(3);
    expect(canvas.width).toBe(3 * SIZE);
    expect(SQUASH_WIDTHS.map(({ factor }: { factor: number }) => factor)).toEqual([0.7, 0.35]);
  });
});

describe.each(SQUASHED)("label-ring frame $frame, the ring squashed to $columns columns", (shape) => {
  const { frame, columns, left } = shape;
  const { at: pixel, opaque: found } = reader(frame);
  const axis = left + (columns - 1) / 2;
  const factor = columns / SIZE;

  it("is the label's width squashed by the factor of its body, and as tall as the label", () => {
    const width = SQUASH_WIDTHS[frame - 1] as { factor: number; columns: number };
    expect(Math.abs(columns - SIZE * width.factor)).toBeLessThan(1);
    const points = found().map((p) => p.split(",").map(Number) as [number, number]);
    expect([
      Math.min(...points.map(([x]) => x)),
      Math.max(...points.map(([x]) => x)),
      Math.min(...points.map(([, y]) => y)),
      Math.max(...points.map(([, y]) => y)),
    ]).toEqual([left, left + columns - 1, 0, SIZE - 1]);
  });

  it("sits exactly in the label hole of the squashed body of the flip sheet", () => {
    const body = frameReader(flip.draw(layout), 125, frame - 1);
    // The record's label cell starts at column 43 and row 43; the hole is the gap in the body's middle row.
    const row = Array.from({ length: 125 }, (_, x) => body.at(x, 62) !== CLEAR);
    const first = row.indexOf(true);
    const last = row.lastIndexOf(true);
    const gap = row.flatMap((solid, x) => (!solid && x > first && x < last ? [x] : []));
    expect([gap[0], gap[gap.length - 1]]).toEqual([43 + left, 43 + left + columns - 1]);
    expect(gap.length).toBe(columns);
  });

  it("outlines the ellipse in ink, with a lit ring just inside it and the inside clear", () => {
    const here = (x: number, y: number) => inside(x, y, columns, left, SIZE, 0);
    const near = (x: number, y: number, test: (x: number, y: number) => boolean) =>
      [[-1, 0], [1, 0], [0, -1], [0, 1]].some(([dx, dy]) => test(x + dx!, y + dy!));
    // The outline is the pixels of the ellipse with a side outside it; the lit ring is the ones touching it.
    const edge = (x: number, y: number) => here(x, y) && near(x, y, (nx, ny) => !here(nx, ny));
    let outline = 0;
    for (let y = 0; y < SIZE; y++) {
      for (let x = 0; x < SIZE; x++) {
        if (edge(x, y)) {
          outline++;
          expect([x, y, pixel(x, y)], "outline").toEqual([x, y, INK]);
        } else if (here(x, y) && near(x, y, edge)) {
          expect([x, y, [MIST, SAGE, SHADE].includes(pixel(x, y))], "lit ring").toEqual([x, y, true]);
        } else {
          expect([x, y, pixel(x, y)], "inside and outside").toEqual([x, y, CLEAR]);
        }
      }
    }
    expect(outline).toBeGreaterThan(60);
  });

  it("lights the ring from the upper left as the full ring is: lit on the left, shaded on the right, never mirrored", () => {
    expect([pixel(left, MID), pixel(left + columns - 1, MID)]).toEqual([INK, INK]);
    expect([pixel(left + 1, MID), pixel(left + columns - 2, MID)]).toEqual([MIST, SHADE]);
    // Each pixel of the lit ring takes its tone from its angle before the squash.
    const lit = found().map((p) => p.split(",").map(Number) as [number, number]).filter(([x, y]) => pixel(x, y) !== INK);
    expect(lit.length).toBeGreaterThan(40);
    for (const [x, y] of lit) {
      const [dx, dy] = [(x - axis) / factor, y - MID];
      const facing = (dx + dy) / (Math.SQRT2 * Math.hypot(dx, dy));
      expect([x, y, pixel(x, y)]).toEqual([x, y, facing < -0.5 ? MIST : facing > 0.5 ? SHADE : SAGE]);
    }
  });

  it("has no cap: the box of today's squashed cap is clear, and the ring's middle row holds only its ink outline, its lit side and its shaded side", () => {
    const { left: capLeft, columns: capColumns } = CAPS[frame]!;
    for (let y = MID - 2; y <= MID + 2; y++) {
      for (let x = capLeft; x < capLeft + capColumns; x++) expect([x, y, pixel(x, y)]).toEqual([x, y, CLEAR]);
    }
    // the squashed cap's silhouette is in the middle of the ring: its columns are the ring's own middle ones
    expect(capLeft + (capColumns - 1) / 2).toBe(left + (columns - 1) / 2);
    const middle = Array.from({ length: columns }, (_v, i) => pixel(left + i, MID));
    expect(middle.filter((v) => v !== CLEAR)).toEqual([INK, MIST, SHADE, INK]);
  });

  it("covers the same pixels left to right about its own middle, and top to bottom", () => {
    const all = new Set(found());
    expect(all.size).toBeGreaterThan(60);
    for (const p of all) {
      const [x, y] = p.split(",").map(Number) as [number, number];
      expect([p, all.has(`${2 * axis - x},${y}`), all.has(`${x},${38 - y}`)]).toEqual([p, true, true]);
    }
  });

  it("is drawn, not resampled: it is not the nearest column squash of frame 0, whose outline breaks", () => {
    const full = grid(0);
    const squashed = grid(frame);
    let differing = 0;
    for (let y = 0; y < SIZE; y++) {
      for (let i = 0; i < columns; i++) {
        const resampled = full[y]![Math.floor(((i + 0.5) * SIZE) / columns)]!;
        if (squashed[y]![left + i] !== resampled) differing++;
      }
    }
    expect(differing).toBeGreaterThan(20);
    // The ring is closed: nothing clear reaches the hole from outside the ring.
    const outside = flood(frame, [0, 0]);
    for (const p of hole(frame)) expect(outside.has(p), p).toBe(false);
  });

  it("has a hole that is clear and enclosed by the ring, as in the full ring", () => {
    const region = hole(frame);
    expect(region.size).toBe(frame === 1 ? 676 : 274);
    const lefts = new Map<number, number>();
    const rights = new Map<number, number>();
    for (const p of region) {
      const [x, y] = p.split(",").map(Number) as [number, number];
      expect(pixel(x, y)).toBe(CLEAR);
      expect([x, y].every((v) => v > 0 && v < SIZE - 1)).toBe(true);
      lefts.set(y, Math.min(lefts.get(y) ?? x, x));
      rights.set(y, Math.max(rights.get(y) ?? x, x));
    }
    // Every row of the hole is walled in by the ink outline on both sides.
    for (const y of lefts.keys()) {
      expect([y, pixel(lefts.get(y)! - 1, y) !== CLEAR, pixel(rights.get(y)! + 1, y) !== CLEAR]).toEqual([y, true, true]);
    }
  });
});

describe("the frames together", () => {
  it("use only the ring's four tones and clear: whole art pixels", () => {
    for (let frame = 0; frame < 3; frame++) {
      const tones = new Set(grid(frame).flat());
      expect([frame, [...tones].every((v) => [INK, SHADE, SAGE, MIST, CLEAR].includes(v))]).toEqual([frame, true]);
    }
  });

  it("are all different, and none is a mirrored copy of another or of itself", () => {
    const frames = [0, 1, 2].map((frame) => grid(frame));
    const mirror = (g: number[][], axis: number) =>
      g.map((row) => row.map((_v, x) => row[2 * axis - x] ?? CLEAR));
    const axes = [19, 18.5, 18.5];
    frames.forEach((a, i) => {
      frames.forEach((b, j) => {
        if (i !== j) expect([i, j, JSON.stringify(a) === JSON.stringify(b)]).toEqual([i, j, false]);
        expect([i, j, JSON.stringify(a) === JSON.stringify(mirror(b, axes[j]!))]).toEqual([i, j, false]);
      });
    });
  });

  it("are deterministic", () => {
    expect(Array.from(labelRing.draw(layout).px)).toEqual(Array.from(canvas.px));
  });
});
