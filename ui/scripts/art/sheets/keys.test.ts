// @vitest-environment node
import { describe, expect, it } from "vitest";

import { INK, MIST, SAGE, SHADE } from "../draw.mjs";
import chassis from "./chassis.mjs";
import keys from "./keys.mjs";
import { frameReader, itIsASheet, layout } from "./testkit";

const W = 34;
const H = 28;
const canvas = keys.draw(layout);
const chassisCanvas = chassis.draw(layout);
/** Frame order: each key idle, then pressed. */
const FRAMES = [
  { key: "keyStartStop", w: 34, h: 28 },
  { key: "keyStartStop", w: 34, h: 28 },
  { key: "key33", w: 20, h: 20 },
  { key: "key33", w: 20, h: 20 },
  { key: "key45", w: 20, h: 20 },
  { key: "key45", w: 20, h: 20 },
];

/** Pixels where a frame differs from the chassis at the key's place, as "x,y". */
const differences = (index: number) => {
  const { key, w, h } = FRAMES[index]!;
  const { x, y } = layout.layers[key];
  const { at } = frameReader(canvas, W, index);
  const found: string[] = [];
  for (let dy = 0; dy < h; dy++) {
    for (let dx = 0; dx < w; dx++) {
      if (at(dx, dy) !== chassisCanvas.px[(y + dy) * chassisCanvas.width + x + dx]) found.push(`${dx},${dy}`);
    }
  }
  return found;
};

describe("keys sheet", () => {
  itIsASheet(keys, {
    count: 6,
    frame: { w: W, h: H },
    anchor: { x: 0, y: 0 },
    hash: "c54a8a87cf686e2749ac594e8f67fa3660c8d71132617260b50629c40a70916b",
  });

  it("is as large as the largest key, and the smaller keys sit in its top left corner", () => {
    const { keyStartStop, key33, key45 } = layout.layers;
    expect([keyStartStop.w, keyStartStop.h, key33.w, key33.h, key45.w, key45.h]).toEqual([W, H, 20, 20, 20, 20]);
    FRAMES.forEach(({ w, h }, index) => {
      const opaque = frameReader(canvas, W, index).opaque();
      expect(opaque).toHaveLength(w * h);
      expect(opaque).toContain(`${w - 1},${h - 1}`);
      expect(opaque).not.toContain(`${w},0`);
    });
  });

  it.each([0, 2, 4])("draws the idle key %i as the chassis does, plus a legend in ink on the cap", (index) => {
    const found = differences(index);
    expect(found.length).toBeGreaterThan(10);
    const { at } = frameReader(canvas, W, index);
    for (const p of found) {
      const [x, y] = p.split(",").map(Number) as [number, number];
      const { w, h } = FRAMES[index]!;
      expect([p, at(x, y)]).toEqual([p, INK]);
      expect([p, x >= 5 && x < w - 5 && y >= 5 && y < h - 5]).toEqual([p, true]);
    }
  });

  it.each([1, 3, 5])("sinks the cap of the pressed key %i: dark cap, shadow on top, lip below", (index) => {
    const { w, h } = FRAMES[index]!;
    const { at } = frameReader(canvas, W, index);
    expect([at(3, 3), at(4, 8), at(w - 5, 8), at(5, 5)]).toEqual([INK, INK, SAGE, SHADE]);
    expect(at(w - 5, h - 5)).toBe(SAGE);
  });

  it("raises the idle cap: lit on the upper left, shaded on the lower right", () => {
    for (const index of [0, 2, 4]) {
      const { w, h } = FRAMES[index]!;
      const { at } = frameReader(canvas, W, index);
      expect([at(4, 8), at(w - 5, 8), at(5, 5)]).toEqual([MIST, SHADE, SAGE]);
      expect(at(w - 5, h - 5)).toBe(SHADE);
    }
  });

  it("puts a different legend on every key", () => {
    const legend = (index: number) => {
      const { w, h } = FRAMES[index]!;
      return differences(index).filter((p) => {
        const [x, y] = p.split(",").map(Number) as [number, number];
        return x >= 5 && x < w - 5 && y >= 5 && y < h - 5;
      });
    };
    expect(new Set([legend(2).join(), legend(4).join()]).size).toBe(2);
    expect(legend(0).length).toBeGreaterThan(legend(2).length);
  });
});
