// @vitest-environment node
import { describe, expect, it } from "vitest";

import { CLEAR, INK, MIST, SAGE, SHADE, circlePoints, toImage } from "../draw.mjs";
import { pixelHash } from "../png.mjs";
import flip, { SQUASH_WIDTHS } from "./flip.mjs";
import labelRing, { drawRing, spindleDiameter } from "./label-ring.mjs";
import { frameReader, itIsASheet, layout, palette } from "./testkit";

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
  { frame: 1, columns: 28, left: 5, spindle: { columns: 4, left: 17 } },
  { frame: 2, columns: 14, left: 12, spindle: { columns: 2, left: 18 } },
] as const;

/** Frame `index` as a grid of tones: `grid[y][x]`. */
const grid = (index: number) =>
  Array.from({ length: SIZE }, (_, y) =>
    Array.from({ length: SIZE }, (_v, x) => canvas.px[y * canvas.width + index * SIZE + x]!),
  );
const reader = (index: number) => frameReader(canvas, SIZE, index);
const frameImage = (index: number) =>
  toImage({ width: SIZE, height: SIZE, px: Uint8Array.from(grid(index).flat()) }, palette);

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
/** The hole of a frame: the clear region the label sits in, from the first clear pixel right of the spindle. */
function hole(index: number) {
  const { at: pixel } = reader(index);
  let x = MID;
  while (pixel(x, MID) !== CLEAR) x++;
  return flood(index, [x, MID]);
}

describe("label-ring sheet", () => {
  itIsASheet(labelRing, {
    count: 3,
    frame: { w: SIZE, h: SIZE },
    anchor: { x: MID, y: MID },
    hash: "2f9b8d2ee82364196aa03c752de453b1005e30fca734d2b6daa957f0d43c5d08",
  });

  it("has the size of the centre label layer", () => {
    expect([layout.layers.label.w, layout.layers.label.h]).toEqual([SIZE, SIZE]);
  });

  it("frame 0 is the single-frame ring of today, pixel for pixel", () => {
    // The pixel hash of the whole sheet before the frames were added: one 39 x 39 frame.
    expect(pixelHash(frameImage(0))).toBe("c5cdc4181dd5a46ecbbee54fe108e155733db043199ae710a2af867d3053779b");
  });

  it("is the recipe of a function of the size: the ring at 39 is frame 0, pixel for pixel", () => {
    const ring = drawRing(SIZE);

    expect([ring.width, ring.height]).toEqual([SIZE, SIZE]);
    expect(Array.from(ring.px)).toEqual(grid(0).flat());
  });

  it("draws a smaller ring of any parity closed, on the middle of its square, with a spindle cap in proportion", () => {
    for (const [size, cap] of [[26, 4], [27, 3], [29, 3], [32, 4], [36, 4], [38, 4], [39, 5]] as const) {
      expect([size, spindleDiameter(size)]).toEqual([size, cap]);
      const ring = drawRing(size);
      expect([ring.width, ring.height]).toEqual([size, size]);
      const middle = (size - 1) / 2;
      // the very edge is ink on the middle row, and the middle of a cap of any parity is not clear
      expect([size, ring.px[Math.floor(middle) * size]]).toEqual([size, INK]);
      expect([size, ring.px[Math.floor(middle) * size + Math.floor(middle)] !== CLEAR]).toEqual([size, true]);
    }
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

  it("puts a spindle in the middle", () => {
    expect([at(MID, MID), at(MID - 2, MID), at(MID, MID - 2), at(MID + 2, MID)]).toEqual([
      SAGE,
      INK,
      INK,
      INK,
    ]);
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
  const { frame, columns, left, spindle } = shape;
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
    const onSpindle = (x: number, y: number) =>
      x >= spindle.left && x < spindle.left + spindle.columns && Math.abs(y - MID) <= 2;
    let outline = 0;
    for (let y = 0; y < SIZE; y++) {
      for (let x = 0; x < SIZE; x++) {
        if (onSpindle(x, y)) continue;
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
    const lit = found().map((p) => p.split(",").map(Number) as [number, number]).filter(([x, y]) => {
      const inner = pixel(x, y) !== INK && !(x >= spindle.left && x < spindle.left + spindle.columns && Math.abs(y - MID) <= 2);
      return inner;
    });
    expect(lit.length).toBeGreaterThan(40);
    for (const [x, y] of lit) {
      const [dx, dy] = [(x - axis) / factor, y - MID];
      const facing = (dx + dy) / (Math.SQRT2 * Math.hypot(dx, dy));
      expect([x, y, pixel(x, y)]).toEqual([x, y, facing < -0.5 ? MIST : facing > 0.5 ? SHADE : SAGE]);
    }
  });

  it("puts the spindle on the middle of the ring, squashed with it", () => {
    const cap = (x: number, y: number) => inside(x, y, spindle.columns, spindle.left, 5, MID - 2);
    // The outline needs a column each side of a lit face: a cap of two columns keeps it on its top and
    // bottom rows only, as the prototype's nearest column of the cap does (ink, then lit and shaded faces).
    const sides = spindle.columns > 2 ? [[-1, 0], [1, 0], [0, -1], [0, 1]] : [[0, -1], [0, 1]];
    const rim = (x: number, y: number) => cap(x, y) && sides.some(([dx, dy]) => !cap(x + dx!, y + dy!));
    const squash = spindle.columns / 5;
    let pixels = 0;
    for (let y = MID - 3; y <= MID + 3; y++) {
      for (let x = spindle.left - 1; x <= spindle.left + spindle.columns; x++) {
        if (!cap(x, y)) {
          expect([x, y, pixel(x, y)], "around the cap").toEqual([x, y, CLEAR]);
        } else if (rim(x, y)) {
          pixels++;
          expect([x, y, pixel(x, y)], "the cap's outline").toEqual([x, y, INK]);
        } else {
          pixels++;
          const [dx, dy] = [(x - axis) / squash, y - MID];
          const facing = (dx + dy) / (Math.SQRT2 * Math.hypot(dx, dy));
          expect([x, y, pixel(x, y)], "the cap's lit face").toEqual([x, y, facing < -0.5 ? MIST : facing > 0.5 ? SHADE : SAGE]);
        }
      }
    }
    // As many columns as the cap squashes to (4 and 2 of its 5), five rows tall, on the ring's own middle.
    expect(pixels).toBe(spindle.columns === 4 ? 16 : 10);
    expect(spindle.left + (spindle.columns - 1) / 2).toBe(axis);
  });

  it("draws the spindle as the prototype's squashed label does: # ink, m mist, s sage, o shade", () => {
    const letter = new Map([[INK, "#"], [MIST, "m"], [SAGE, "s"], [SHADE, "o"], [CLEAR, "."]]);
    const shown = Array.from({ length: 5 }, (_, k) =>
      Array.from({ length: spindle.columns }, (_v, i) => letter.get(pixel(spindle.left + i, MID - 2 + k))).join(""),
    );
    // The prototype's nearest column of the full cap (.###. #mms# #mso# #soo# .###.), read from 58-flip's code.
    expect(shown).toEqual(spindle.columns === 4 ? [".##.", "#ms#", "#mo#", "#so#", ".##."] : ["##", "ms", "mo", "so", "##"]);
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
    expect(region.size).toBe(frame === 1 ? 660 : 264);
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
