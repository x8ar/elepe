// @vitest-environment node
import { describe, expect, it } from "vitest";

import { CLEAR, INK, SAGE, SHADE } from "../draw.mjs";
import flip from "./flip.mjs";
import { frameReader, itIsASheet, layout } from "./testkit";

const SIZE = 125;
const MID = 62;
const canvas = flip.draw(layout);
/** Half the width of the record seen at an angle on its way over, frame by frame. */
const HALF_WIDTHS = [53, 34, 12, 12, 34, 53];

describe("flip sheet", () => {
  itIsASheet(flip, {
    count: 6,
    frame: { w: SIZE, h: SIZE },
    anchor: { x: MID, y: MID },
    hash: "5d148859911d165a4998fa97d587696a1cc3eaf005259ebce2858c3902d4eab6",
  });

  it.each(HALF_WIDTHS.map((half, i) => [i, half] as const))(
    "squeezes frame %i to a solid ellipse %i pixels either side of the spindle, full height",
    (i, half) => {
      const { at } = frameReader(canvas, SIZE, i);
      for (let x = MID - half; x <= MID + half; x++) expect([x, at(x, MID)]).not.toEqual([x, CLEAR]);
      expect([at(MID - half - 1, MID), at(MID + half + 1, MID)]).toEqual([CLEAR, CLEAR]);
      expect(at(MID, 0)).not.toBe(CLEAR);
      expect(at(MID, 124)).not.toBe(CLEAR);
      expect(at(MID, MID)).toBe(INK);
    },
  );

  it("narrows to a sliver and widens again, the second half mirroring the first", () => {
    const sizes = HALF_WIDTHS.map((_, i) => frameReader(canvas, SIZE, i).opaque().length);
    expect(sizes[0]).toBeGreaterThan(sizes[1]!);
    expect(sizes[1]).toBeGreaterThan(sizes[2]!);
    expect(sizes.slice(3)).toEqual([sizes[2], sizes[1], sizes[0]]);
  });

  it("is lit on the left before the turn and on the right after it", () => {
    const rim = (i: number, half: number) => {
      const { at } = frameReader(canvas, SIZE, i);
      return [at(MID - half, MID), at(MID + half, MID)];
    };
    expect(rim(0, 53)).toEqual([SAGE, SHADE]);
    expect(rim(2, 12)).toEqual([SAGE, SHADE]);
    expect(rim(3, 12)).toEqual([SHADE, SAGE]);
    expect(rim(5, 53)).toEqual([SHADE, SAGE]);
  });

  it("is different in every frame", () => {
    const looks = HALF_WIDTHS.map((_, i) => {
      const { at } = frameReader(canvas, SIZE, i);
      return Array.from({ length: SIZE * SIZE }, (_v, j) => at(j % SIZE, Math.floor(j / SIZE))).join();
    });
    expect(new Set(looks).size).toBe(6);
  });
});
