// @vitest-environment node
import { describe, expect, it } from "vitest";

import { CLEAR, INK, MIST, SAGE, SHADE } from "../draw.mjs";
import flip, { FLIP_FRAMES, SQUASH_WIDTHS } from "./flip.mjs";
import record from "./record.mjs";
import { draw as drawSheen, SHEEN_FRAMES } from "./sheen.mjs";
import { frameReader, itIsASheet, layout } from "./testkit";

const SIZE = 125;
const MID = 62;
const canvas = flip.draw(layout);
const recordCanvas = record.draw(layout);
const sheenCanvas = drawSheen(layout);
const TONES = [INK, SHADE, SAGE, MIST];

/** The 125 x 125 frame `index` of a strip as rows of tones (CLEAR for transparent). */
function rows(strip: { width: number; px: Uint8Array }, index: number): number[][] {
  return Array.from({ length: SIZE }, (_, y) =>
    Array.from({ length: SIZE }, (_v, x) => strip.px[y * strip.width + index * SIZE + x]!),
  );
}

/**
 * Pillow's `resize((columns, 125), NEAREST)` pasted at (125 - columns) // 2, written out independently of
 * the generator: output column i reads source column floor((i + 0.5) x 125 / columns).
 */
function pillowSquash(source: number[][], columns: number): number[][] {
  const left = Math.floor((SIZE - columns) / 2);
  return source.map((row) =>
    row.map((_v, x) => {
      const i = x - left;
      return i < 0 || i >= columns ? CLEAR : row[Math.floor(((i + 0.5) * SIZE) / columns)]!;
    }),
  );
}

const opaqueColumns = (frame: number[][]) => {
  const found = new Set<number>();
  frame.forEach((row) => row.forEach((v, x) => v !== CLEAR && found.add(x)));
  return [...found].sort((a, b) => a - b);
};
const mirrored = (frame: number[][]) => frame.map((row) => [...row].reverse());
const count = (frame: number[][], tone: number) => frame.flat().filter((v) => v === tone).length;

const body = (width: number) => rows(canvas, FLIP_FRAMES.body + width);
const shadow = (index: number) => rows(canvas, FLIP_FRAMES.shadow + index);
const sheen = (width: number, k: number) => rows(canvas, FLIP_FRAMES.sheen + width * SHEEN_FRAMES.length + k);

describe("flip sheet", () => {
  itIsASheet(flip, {
    count: 15,
    frame: { w: SIZE, h: SIZE },
    anchor: { x: MID, y: MID },
    hash: "0a621f3836a645826e9462754e334f719c50a23622b6e0573d9a34ee95ae9ed5",
  });

  it("exports the squash widths: 70 % and 35 % of the record, as 88 and 44 columns", () => {
    expect(SQUASH_WIDTHS).toEqual([
      { factor: 0.7, columns: 88 },
      { factor: 0.35, columns: 44 },
    ]);
    for (const { factor, columns } of SQUASH_WIDTHS) expect(columns).toBe(Math.round(SIZE * factor));
  });

  it("lays out 15 frames: two bodies, the edge, four shadows, then the sheen at each width", () => {
    expect(FLIP_FRAMES).toEqual({ body: 0, edge: 2, shadow: 3, sheen: 7 });
    expect(FLIP_FRAMES.sheen + SQUASH_WIDTHS.length * SHEEN_FRAMES.length).toBe(flip.count);
  });

  describe.each(SQUASH_WIDTHS.map((w, i) => [i, w.columns] as const))("the body at width %i (%i columns)", (i, columns) => {
    it("is the record sheet's canvas at that many columns, nearest column, centred (Pillow's resize)", () => {
      expect(body(i)).toEqual(pillowSquash(rows(recordCanvas, 0), columns));
    });

    it("is lit on the left as on the record, never mirrored: more lit rim on its left half than on its right", () => {
      const frame = body(i);
      const cols = opaqueColumns(frame);
      expect(cols[0]).toBeGreaterThanOrEqual(Math.floor((SIZE - columns) / 2));
      expect(cols.at(-1)).toBeLessThanOrEqual(Math.floor((SIZE - columns) / 2) + columns - 1);
      const lit = (from: number, to: number) =>
        frame.reduce((n, row) => n + row.slice(from, to).filter((v) => v === SAGE).length, 0);
      const centre = Math.floor((SIZE - columns) / 2) + columns / 2;
      expect(lit(0, centre)).toBeGreaterThan(lit(centre, SIZE));
    });

    it("keeps the label hole clear and holds no label: only the rim, the disc and the baked wedges", () => {
      const frame = body(i);
      const centre = Math.floor((SIZE - columns) / 2) + columns / 2;
      for (let y = MID - 8; y <= MID + 8; y++) {
        for (let x = Math.round(centre) - 3; x <= Math.round(centre) + 3; x++) expect([x, y, frame[y]![x]]).toEqual([x, y, CLEAR]);
      }
      expect(count(frame, MIST)).toBe(0);
    });

    it("carries the sheen frame in effect: the four overlays are the sheen sheet's frames at that width", () => {
      SHEEN_FRAMES.forEach((_f, k) => {
        expect(sheen(i, k)).toEqual(pillowSquash(rows(sheenCanvas, k), columns));
      });
    });
  });

  it("has the edge of the prototype: an ink band 4 px wide on columns 61 to 64, rows 1 to 123, a mist line down column 63", () => {
    const frame = rows(canvas, FLIP_FRAMES.edge);
    for (let y = 0; y < SIZE; y++) {
      for (let x = 0; x < SIZE; x++) {
        const band = x >= 61 && x <= 64 && y >= 1 && y <= 123;
        const line = x === 63 && y >= 3 && y <= 121;
        expect([x, y, frame[y]![x]]).toEqual([x, y, line ? MIST : band ? INK : CLEAR]);
      }
    }
  });

  it("carries the prototype's glint: the sage cores of sheen frame 1 are 106 at 70 % and 54 at 35 % (counted with Pillow)", () => {
    // Pillow's nearest squash of each sheen frame, counted outside this generator, for all four frames.
    expect([0, 1, 2, 3].map((k) => count(sheen(0, k), SAGE))).toEqual([98, 106, 98, 106]);
    expect([0, 1, 2, 3].map((k) => count(sheen(1, k), SAGE))).toEqual([50, 54, 52, 54]);
  });

  describe("the lift shadow frames", () => {
    // Each shadow's width and where it starts: the edge's lens sits on the edge's own columns, 61 to 64.
    const WIDTHS = [SIZE, 88, 44, 4];
    const LEFTS = [0, 18, 40, 61];

    it.each(WIDTHS.map((w, i) => [i, w] as const))("frame %i is one solid ink ellipse %i columns wide and 125 rows tall, centred", (i, width) => {
      const frame = shadow(i);
      const left = LEFTS[i]!;
      let widest = 0;
      frame.forEach((row, y) => {
        const filled = row.map((v, x) => (v === CLEAR ? -1 : x)).filter((x) => x >= 0);
        expect(row.every((v) => v === CLEAR || v === INK)).toBe(true);
        expect(filled.length).toBeGreaterThan(0);
        // One run, centred on the body's centre (left + (width - 1) / 2).
        expect(filled.at(-1)! - filled[0]! + 1).toBe(filled.length);
        expect(filled[0]! + filled.at(-1)!).toBe(2 * left + width - 1);
        widest = Math.max(widest, filled.length);
        // An ellipse: never wider than the row nearer the middle.
        if (y > 0 && y <= MID) expect(filled.length).toBeGreaterThanOrEqual(frame[y - 1]!.filter((v) => v !== CLEAR).length);
      });
      expect(widest).toBe(width);
      expect(frame[MID]!.filter((v) => v !== CLEAR).length).toBe(width);
    });

    it.each([0, 1, 2])("frame %i is the silhouette of the body it sits under: nothing the body covers is bare", (i) => {
      const under = i === 0 ? rows(recordCanvas, 0) : body(i - 1);
      const frame = shadow(i);
      under.forEach((row, y) =>
        row.forEach((v, x) => {
          // The hole is clear in the body but covered by the shadow (a solid ellipse).
          if (v !== CLEAR) expect([x, y, frame[y]![x]]).toEqual([x, y, INK]);
        }),
      );
    });
  });

  it("has no mirrored copy: no frame is the mirror image of another (the second half of the flip reuses the same bodies)", () => {
    const frames = Array.from({ length: flip.count }, (_, i) => rows(canvas, i));
    frames.forEach((a, i) =>
      frames.forEach((b, j) => {
        if (i !== j) expect([i, j, JSON.stringify(mirrored(a)) === JSON.stringify(b)]).toEqual([i, j, false]);
      }),
    );
  });

  it("uses only the four tones and clear, and every frame differs from every other", () => {
    const looks = new Set<string>();
    for (let i = 0; i < flip.count; i++) {
      const { at } = frameReader(canvas, SIZE, i);
      const seen = new Set<number>();
      for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) seen.add(at(x, y));
      for (const tone of seen) expect([...TONES, CLEAR]).toContain(tone);
      looks.add(rows(canvas, i).flat().join());
    }
    expect(looks.size).toBe(flip.count);
  });

  it("is deterministic", () => {
    expect(Array.from(flip.draw(layout).px)).toEqual(Array.from(canvas.px));
  });
});
