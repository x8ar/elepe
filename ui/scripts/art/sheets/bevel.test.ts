// @vitest-environment node
import { describe, expect, it } from "vitest";

import { CLEAR, INK, MIST, SAGE, SHADE } from "../draw.mjs";
import bevel, { BEVEL_FRAMES } from "./bevel.mjs";
import { frameReader, itIsASheet } from "./testkit";

const SIZE = 9;
const canvas = bevel.draw();
const NAMES = ["button", "panel", "scroll"];

describe("bevel sheet", () => {
  itIsASheet(bevel, {
    count: 3,
    frame: { w: SIZE, h: SIZE },
    anchor: { x: 0, y: 0 },
    hash: "409a4ce2dd4eff4af6a03b04ff6cbcde8c12782df8572043da8cc6059836a9cc",
  });

  it("names its frames in the order the UI looks them up", () => {
    expect(BEVEL_FRAMES).toEqual(NAMES);
  });

  describe.each(NAMES.map((name, i) => [name, i] as const))("%s, as a 9-slice with 4 pixel corners", (_name, i) => {
    const { at, opaque } = frameReader(canvas, SIZE, i);

    it("has stepped corners and is solid everywhere else", () => {
      expect([at(0, 0), at(8, 0), at(0, 8), at(8, 8)]).toEqual([CLEAR, CLEAR, CLEAR, CLEAR]);
      expect(opaque()).toHaveLength(81 - 4);
    });

    it("is outlined in ink", () => {
      expect([at(4, 0), at(0, 4), at(8, 4), at(4, 8)]).toEqual([INK, INK, INK, INK]);
    });

    it("can be stretched: the middle pixel of each edge repeats and the inside is one tone", () => {
      for (let y = 0; y < SIZE; y++) expect([y, at(3, y), at(4, y)]).toEqual([y, at(5, y), at(5, y)]);
      for (let x = 0; x < SIZE; x++) expect([x, at(x, 3), at(x, 4)]).toEqual([x, at(x, 5), at(x, 5)]);
      const inside = new Set<number>();
      for (let y = 2; y <= 6; y++) for (let x = 2; x <= 6; x++) inside.add(at(x, y));
      expect(inside.size).toBe(1);
    });
  });

  it("raises the button: lit on the upper left, shaded on the lower right, sage inside", () => {
    const { at } = frameReader(canvas, SIZE, 0);
    expect([at(1, 4), at(4, 1), at(7, 4), at(4, 7), at(4, 4)]).toEqual([MIST, MIST, SHADE, SHADE, SAGE]);
  });

  it("sinks the panel: a lit lip on the lower right, shade inside", () => {
    const { at } = frameReader(canvas, SIZE, 1);
    expect([at(1, 4), at(4, 1), at(7, 4), at(4, 7), at(4, 4)]).toEqual([SHADE, SHADE, SAGE, SAGE, SHADE]);
  });

  it("makes the scroll track a dark groove: ink inside, a shade lip on the lower right", () => {
    const { at } = frameReader(canvas, SIZE, 2);
    expect([at(1, 4), at(4, 1), at(7, 4), at(4, 7), at(4, 4)]).toEqual([INK, INK, SHADE, SHADE, INK]);
  });
});
