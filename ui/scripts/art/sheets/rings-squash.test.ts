// @vitest-environment node
import { describe, expect, it } from "vitest";

import { CLEAR, SAGE, findDoubled, findOrphans } from "../draw.mjs";
import flip, { FLIP_FRAMES, SQUASH_WIDTHS } from "./flip.mjs";
import rings from "./rings.mjs";
import ringsSquash, { RADII, ringColumns } from "./rings-squash.mjs";
import { frameReader, itIsASheet, layout } from "./testkit";

const SIZE = 125;
const MID = 62;
const canvas = ringsSquash.draw(layout);
const flipCanvas = flip.draw(layout);
const fullRings = rings.draw(layout);

/** Frame `index` as rows of tones. */
const rows = (strip: { width: number; px: Uint8Array }, index: number, size = SIZE) =>
  Array.from({ length: size }, (_, y) =>
    Array.from({ length: size }, (_v, x) => strip.px[y * strip.width + index * size + x]!),
  );
const frameOf = (index: number) => rows(canvas, index);
const frameCanvas = (index: number) => ({
  width: SIZE,
  height: SIZE,
  px: Uint8Array.from(frameOf(index).flat()),
});
const lit = (frame: number[][]) =>
  frame.flatMap((row, y) => row.flatMap((v, x) => (v === SAGE ? [[x, y] as const] : [])));
/** Frame of a radius at a width index, the order the UI computes: 33 per width, radius 26 first. */
const at = (radius: number, widthIndex: number) => widthIndex * 33 + (radius - 26);

describe("rings-squash sheet", () => {
  itIsASheet(ringsSquash, {
    count: 66,
    frame: { w: SIZE, h: SIZE },
    anchor: { x: MID, y: MID },
    hash: "359a5ea057866b16f3a0236a04c0b805ea26190341d08af534e29005e35ef948",
  });

  it("holds two widths of 33 radii, 26 to 58: 66 frames, width by width, radius 26 first", () => {
    expect(RADII).toEqual(Array.from({ length: 33 }, (_, i) => 26 + i));
    expect(ringsSquash.count).toBe(SQUASH_WIDTHS.length * 33);
    SQUASH_WIDTHS.forEach((_w: unknown, widthIndex: number) =>
      RADII.forEach((radius: number) => {
        const rowsLit = new Set(lit(frameOf(at(radius, widthIndex))).map(([, y]) => y));
        // The ring is as tall as its radius says: the frame's own rows tell which frame it is.
        expect([widthIndex, radius, Math.min(...rowsLit), Math.max(...rowsLit)]).toEqual([
          widthIndex,
          radius,
          MID - radius,
          MID + radius,
        ]);
      }),
    );
  });

  it("uses only the rings' tone and clear", () => {
    for (let i = 0; i < ringsSquash.count; i++) {
      const tones = new Set(frameOf(i).flat());
      expect([...tones].every((v) => v === SAGE || v === CLEAR)).toBe(true);
    }
    const tone = new Set(fullRings.px);
    expect(tone.has(SAGE)).toBe(true);
  });

  it("draws each frame as one closed one-pixel ellipse and nothing else: no orphan, no doubled pixel, nothing gets through", () => {
    for (let i = 0; i < ringsSquash.count; i++) {
      const frame = frameCanvas(i);
      const grid = frameOf(i);
      expect([i, findOrphans(frame, SAGE)]).toEqual([i, []]);
      expect([i, findDoubled(frame, SAGE)]).toEqual([i, []]);
      // Closed: flooding from the corner cannot reach the middle without crossing the ring.
      const reached = new Set<string>();
      const stack: [number, number][] = [[0, 0]];
      while (stack.length > 0) {
        const [x, y] = stack.pop()!;
        const key = `${x},${y}`;
        if (x < 0 || y < 0 || x >= SIZE || y >= SIZE || reached.has(key) || grid[y]![x] === SAGE) continue;
        reached.add(key);
        stack.push([x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]);
      }
      expect([i, reached.has(`${MID},${MID}`)]).toEqual([i, false]);
    }
  });

  it.each([
    // [radius, widthIndex, columns]: a ring as wide as its full ring (2r + 1) squashed to the body's width
    [26, 0, 38],
    [42, 0, 60],
    [58, 0, 82],
    [26, 1, 18],
    [42, 1, 30],
    [58, 1, 42],
  ])("the ring of radius %i at width %i is %i columns wide: its full width squashed like the body", (radius, widthIndex, columns) => {
    const cols = new Set(lit(frameOf(at(radius, widthIndex))).map(([x]) => x));
    expect(Math.max(...cols) - Math.min(...cols) + 1).toBe(columns);
    expect(ringColumns(radius, SQUASH_WIDTHS[widthIndex]!.columns)).toBe(columns);
  });

  it("is as wide as its ring squashed by the body's factor, to within one column, for every radius", () => {
    SQUASH_WIDTHS.forEach(({ columns }: { columns: number }, widthIndex: number) =>
      RADII.forEach((radius: number) => {
        const xs = lit(frameOf(at(radius, widthIndex))).map(([x]) => x);
        const width = Math.max(...xs) - Math.min(...xs) + 1;
        expect(Math.abs(width - ((2 * radius + 1) * columns) / SIZE)).toBeLessThanOrEqual(1);
      }),
    );
  });

  it("is centred on the squashed body (columns 61 and 62, row 62) and symmetric about both axes", () => {
    // The bodies of `flip` sit on 61.5: x and 123 - x are mirrors; the middle row is 62.
    const broken: string[] = [];
    for (let i = 0; i < ringsSquash.count; i++) {
      const frame = frameOf(i);
      for (const [x, y] of lit(frame)) {
        if (frame[y]![123 - x] !== SAGE || frame[124 - y]![x] !== SAGE) broken.push(`${i}:${x},${y}`);
      }
    }
    expect(broken).toEqual([]);
  });

  it("keeps every ring on the approved body of its width: no ring pixel is drawn off the squashed record", () => {
    const off: string[] = [];
    SQUASH_WIDTHS.forEach((_w: unknown, widthIndex: number) => {
      const body = frameReader(flipCanvas, SIZE, FLIP_FRAMES.body + widthIndex);
      RADII.forEach((radius: number) => {
        for (const [x, y] of lit(frameOf(at(radius, widthIndex)))) {
          if (body.at(x, y) === CLEAR) off.push(`${widthIndex}:${radius}:${x},${y}`);
        }
      });
    });
    expect(off).toEqual([]);
  });

  it("is no mirrored or shifted copy: every frame is its own, and none is a full-width ring", () => {
    const looks = new Set<string>();
    for (let i = 0; i < ringsSquash.count; i++) looks.add(frameOf(i).flat().join());
    expect(looks.size).toBe(ringsSquash.count);
    const full = new Set(Array.from({ length: 33 }, (_, i) => rows(fullRings, i).flat().join()));
    for (const look of looks) expect(full.has(look)).toBe(false);
  });

  it("is deterministic", () => {
    expect(Array.from(ringsSquash.draw(layout).px)).toEqual(Array.from(canvas.px));
  });
});
