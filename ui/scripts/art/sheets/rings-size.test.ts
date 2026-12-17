// @vitest-environment node
import { describe, expect, it } from "vitest";

import { CLEAR, SAGE, circlePoints, createCanvas, edgeMask, findDoubled, findOrphans, getPixel, roundMask } from "../draw.mjs";
import rings, { RING_RADII } from "./rings.mjs";
import ringsSize, { RINGS_SIZE_FIRST, RINGS_SIZE_LAST, ringsSizeFrame } from "./rings-size.mjs";
import { itIsASheet, layout } from "./testkit";

const SIZE = 125;
const MID = 62;
const canvas = ringsSize.draw(layout);
const ringsCanvas = rings.draw(layout);

const DIAMETERS = Array.from({ length: 82 }, (_, k) => 34 + k);

type Frame = number[][];
/** Frame `index` of a strip as rows of tones. */
const rows = (strip: { width: number; px: Uint8Array }, index: number): Frame =>
  Array.from({ length: SIZE }, (_, y) => Array.from({ length: SIZE }, (_v, x) => strip.px[y * strip.width + index * SIZE + x]!));
const key = (x: number, y: number) => `${x},${y}`;
const opaque = (frame: Frame) => frame.flatMap((row, y) => row.flatMap((v, x) => (v === CLEAR ? [] : [key(x, y)])));
const asCanvas = (frame: Frame) => ({ width: SIZE, height: SIZE, px: Uint8Array.from(frame.flat()) });

/** The first column and row of a shape `d` across in its cell: even and odd alike share the disc's middle (`cellOffset`). */
const cellOffset = (d: number) => Math.floor((SIZE - d) / 2);
/** The pixel its middle is on: 62 for an odd diameter, 61.5 for an even one. */
const centre = (d: number) => cellOffset(d) + (d - 1) / 2;

/** The circle of diameter `d` as the design draws it: an even one is the edge of `roundMask`, an odd one is `circlePoints`. */
function expected(d: number): Set<string> {
  const mid = centre(d);
  if (d % 2 === 1) return new Set(circlePoints((d - 1) / 2).map(([dx, dy]: number[]) => key(mid + dx!, mid + dy!)));
  const c = createCanvas(SIZE, SIZE);
  const edge = edgeMask(c, roundMask(c, mid, mid, d));
  return new Set(Array.from(edge).flatMap((v, i) => (v === 1 ? [key(i % SIZE, Math.floor(i / SIZE))] : [])));
}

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

describe("rings-size sheet", () => {
  itIsASheet(ringsSize, {
    count: 82,
    frame: { w: SIZE, h: SIZE },
    anchor: { x: MID, y: MID },
    hash: "afa1ac7659dc5563f6d3eaf8deaf2eea56df681675058d6eef4ce1ae7c9947ab",
  });

  it("has 82 frames, frame = diameter - 34, and is under 16,384 px wide", () => {
    expect([RINGS_SIZE_FIRST, RINGS_SIZE_LAST]).toEqual([34, 115]);
    expect(ringsSize.count).toBe(82);
    expect([canvas.width, canvas.height]).toEqual([82 * SIZE, SIZE]);
    expect(canvas.width).toBe(10250);
    expect(canvas.width).toBeLessThan(16384);
    expect([34, 35, 53, 82, 115].map(ringsSizeFrame)).toEqual([0, 1, 19, 48, 81]);
    for (const d of DIAMETERS) expect([d, ringsSizeFrame(d)]).toEqual([d, d - 34]);
  });

  it("every ring is one closed 1 px sage circle of the parity of its diameter on the disc's middle, an even one the edge of roundMask, an odd one circlePoints", () => {
    for (const d of DIAMETERS) {
      const frame = rows(canvas, ringsSizeFrame(d));
      const shape = new Set(opaque(frame));
      // exactly the circle of the design and nothing else, in one tone
      expect([d, [...shape].sort()]).toEqual([d, [...expected(d)].sort()]);
      expect([d, new Set(frame.flat().filter((v) => v !== CLEAR))]).toEqual([d, new Set([SAGE])]);
      // d across, on the cell's middle: the first column and row are `cellOffset(d)` and the box shares the disc's middle
      const points = [...shape].map((p) => p.split(",").map(Number) as [number, number]);
      const [xs, ys] = [points.map(([x]) => x), points.map(([, y]) => y)];
      expect([d, Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]).toEqual([
        d,
        cellOffset(d),
        cellOffset(d) + d - 1,
        cellOffset(d),
        cellOffset(d) + d - 1,
      ]);
      expect([d, (Math.min(...xs) + Math.max(...xs)) / 2]).toEqual([d, centre(d)]);
      expect([d, centre(d)]).toEqual([d, d % 2 === 1 ? MID : MID - 0.5]);
      // closed: the flood from the corner never reaches the middle, and the line is one pixel thick (no pixel has all four sides lit)
      expect([d, flood(frame, [0, 0]).has(key(MID, MID))]).toEqual([d, false]);
      for (const [x, y] of points) {
        expect([d, x, y, [[-1, 0], [1, 0], [0, -1], [0, 1]].every(([dx, dy]) => frame[y! + dy!]![x! + dx!] === SAGE)]).toEqual([d, x, y, false]);
      }
      // whole and clean: no stray pixel and no doubled corner
      expect([d, findOrphans(asCanvas(frame), SAGE)]).toEqual([d, []]);
      expect([d, findDoubled(asCanvas(frame), SAGE)]).toEqual([d, []]);
    }
  });

  it("the odd diameters 53 to 115 equal the `rings` frames of radius 26 to 57, pixel for pixel", () => {
    const odd = DIAMETERS.filter((d) => d >= 53 && d % 2 === 1);
    expect(odd).toHaveLength(32);
    for (const d of odd) {
      const radius = (d - 1) / 2;
      expect(RING_RADII).toContain(radius);
      expect([d, rows(canvas, ringsSizeFrame(d))]).toEqual([d, rows(ringsCanvas, radius - 26)]);
    }
  });

  it("gives every diameter its own circle, and each is larger than the one before", () => {
    const counts = DIAMETERS.map((d) => opaque(rows(canvas, ringsSizeFrame(d))).length);
    expect([...counts].sort((a, b) => a - b)).toEqual(counts);
    expect(new Set(DIAMETERS.map((d) => [...opaque(rows(canvas, ringsSizeFrame(d)))].join("|"))).size).toBe(82);
  });

  it("keeps the frames apart: nothing is drawn in the outer 4 pixels of a frame", () => {
    for (const d of DIAMETERS) {
      const frame = rows(canvas, ringsSizeFrame(d));
      for (const line of [0, 1, 2, 3, 121, 122, 123, 124]) {
        expect([d, line, getPixel(canvas, ringsSizeFrame(d) * SIZE + line, MID), frame[line]![MID]]).toEqual([d, line, CLEAR, CLEAR]);
      }
    }
  });

  it("is deterministic: two draws are the same pixels", () => {
    expect(Array.from(ringsSize.draw(layout).px)).toEqual(Array.from(canvas.px));
  });
});
