// @vitest-environment node
import { describe, expect, it } from "vitest";

import { CLEAR, SAGE, SHADE } from "../draw.mjs";
import sheen, { SHEEN_FRAMES } from "./sheen.mjs";
import { frameReader, itIsASheet, layout } from "./testkit";

const SIZE = 125;
const MID = 62;
const canvas = sheen.draw(layout);
/** The record sheet's sheen lies around this direction (degrees, y down) and its opposite. */
const AXIS = -40;
const FRAMES: { shift: number; half: number }[] = SHEEN_FRAMES;

/** Smallest angle in degrees between two directions. */
const turn = (a: number, b: number) => Math.abs(((a - b + 540) % 360) - 180);
const polar = (p: string) => {
  const [x, y] = p.split(",").map(Number) as [number, number];
  return { x, y, r: Math.hypot(x - MID, y - MID), a: (Math.atan2(y - MID, x - MID) * 180) / Math.PI };
};
const offAxis = (a: number, axis: number) => Math.min(turn(a, axis), turn(a, axis + 180));

describe("sheen sheet", () => {
  itIsASheet(sheen, {
    count: 4,
    frame: { w: SIZE, h: SIZE },
    anchor: { x: MID, y: MID },
    hash: "048519761effe785a1e9fd035fc520057e726e6753ef2a7a1dd58b61d9052e62",
  });

  it("describes four different frames", () => {
    expect(FRAMES).toHaveLength(4);
    expect(new Set(FRAMES.map((f) => JSON.stringify(f))).size).toBe(4);
  });

  it.each([0, 1, 2, 3])(
    "keeps frame %i to two opposite wedges on the checker, between radius 24 and 56",
    (i) => {
      const { shift, half } = FRAMES[i]!;
      const { opaque, at } = frameReader(canvas, SIZE, i);
      const found = opaque();
      expect(found.length).toBeGreaterThan(100);
      for (const p of found) {
        const { x, y, r, a } = polar(p);
        expect([p, r >= 24 && r <= 56]).toEqual([p, true]);
        expect([p, offAxis(a, AXIS + shift) <= half + 1]).toEqual([p, true]);
        expect([p, [SHADE, SAGE].includes(at(x, y))]).toEqual([p, true]);
        expect([p, (x + y) % 2]).toEqual([p, 0]);
      }
    },
  );

  it("puts a sage highlight in the core of each wedge and nowhere else", () => {
    FRAMES.forEach(({ shift }, i) => {
      const core = frameReader(canvas, SIZE, i).of(SAGE);
      expect(core.length).toBeGreaterThan(10);
      for (const p of core) {
        const { r, a } = polar(p);
        expect([p, r >= 30 && r <= 50 && offAxis(a, AXIS + shift) <= 6]).toEqual([p, true]);
      }
    });
  });

  it("turns half a turn into itself: the two wedges are opposite", () => {
    for (let i = 0; i < 4; i++) {
      const { at, opaque } = frameReader(canvas, SIZE, i);
      for (const p of opaque()) {
        const { x, y } = polar(p);
        expect([p, at(2 * MID - x, 2 * MID - y)]).toEqual([p, at(x, y)]);
      }
    }
  });

  it("leaves the label hole and the corners clear", () => {
    const { at } = frameReader(canvas, SIZE, 0);
    expect([at(MID, MID), at(0, 0), at(124, 124)]).toEqual([CLEAR, CLEAR, CLEAR]);
  });

  it("is different in every frame", () => {
    const looks = [0, 1, 2, 3].map((i) => {
      const read = frameReader(canvas, SIZE, i);
      return [...read.of(SHADE), "|", ...read.of(SAGE)].join();
    });
    expect(new Set(looks).size).toBe(4);
  });
});
