// @vitest-environment node
import { describe, expect, it } from "vitest";

import { INK, MIST, SAGE, SHADE } from "../draw.mjs";
import { PLAY_WIDE, STOP } from "./glyphs.mjs";
import chassis from "./chassis.mjs";
import keys from "./keys.mjs";
import { frameReader, itIsASheet, layout } from "./testkit";

const W = 34;
const H = 28;
const canvas = keys.draw(layout);
const chassisCanvas = chassis.draw(layout);

/** Pixels where a frame differs from the chassis at the key's place, as "x,y". */
const differences = (index: number) => {
  const { x, y } = layout.layers.keyStartStop;
  const { at } = frameReader(canvas, W, index);
  const found: string[] = [];
  for (let dy = 0; dy < H; dy++) {
    for (let dx = 0; dx < W; dx++) {
      if (at(dx, dy) !== chassisCanvas.px[(y + dy) * chassisCanvas.width + x + dx]) found.push(`${dx},${dy}`);
    }
  }
  return found;
};

describe("keys sheet", () => {
  itIsASheet(keys, {
    count: 2,
    frame: { w: W, h: H },
    anchor: { x: 0, y: 0 },
    hash: "eddd5f20683c78b1c423e8c83da04c06b1aa03ae37fde632bdf77efaef14d3cf",
  });

  it("holds the Drop/Lift key alone, idle then pressed: 2 frames as large as the keyStartStop layer, fully opaque", () => {
    const { keyStartStop } = layout.layers;
    expect([keyStartStop.w, keyStartStop.h]).toEqual([W, H]);
    expect(Object.keys(layout.layers)).not.toContain("key33");
    expect(keys.count).toBe(2);
    for (const index of [0, 1]) {
      const opaque = frameReader(canvas, W, index).opaque();
      expect(opaque).toHaveLength(W * H);
    }
  });

  it("draws the idle key as the chassis does, plus a legend in ink on the cap", () => {
    const found = differences(0);
    expect(found.length).toBeGreaterThan(10);
    const { at } = frameReader(canvas, W, 0);
    for (const p of found) {
      const [x, y] = p.split(",").map(Number) as [number, number];
      expect([p, at(x, y)]).toEqual([p, INK]);
      expect([p, x >= 5 && x < W - 5 && y >= 5 && y < H - 5]).toEqual([p, true]);
    }
  });

  it("puts a play triangle and a stop square on the cap: the legend of a Drop/Lift key", () => {
    const legend = differences(0).map((p) => p.split(",").map(Number) as [number, number]);
    const count = (rows: string[]) => rows.join("").split("#").length - 1;
    expect(legend).toHaveLength(count(PLAY_WIDE) + count(STOP));
    // The triangle is left of the square and both are centred on the cap's middle row.
    const [xs, ys] = [legend.map(([x]) => x), legend.map(([, y]) => y)];
    expect(Math.min(...xs)).toBeLessThan(W / 2);
    expect(Math.max(...xs)).toBeGreaterThan(W / 2);
    expect(Math.abs((Math.min(...ys) + Math.max(...ys)) / 2 - (H - 1) / 2)).toBeLessThanOrEqual(1);
  });

  it("sinks the cap of the pressed key: dark cap, shadow on top, lip below, legend in mist", () => {
    const { at } = frameReader(canvas, W, 1);
    expect([at(3, 3), at(4, 8), at(W - 5, 8), at(5, 5)]).toEqual([INK, INK, SAGE, SHADE]);
    expect(at(W - 5, H - 5)).toBe(SAGE);
    expect(frameReader(canvas, W, 1).of(MIST).length).toBeGreaterThan(30);
  });

  it("raises the idle cap: lit on the upper left, shaded on the lower right", () => {
    const { at } = frameReader(canvas, W, 0);
    expect([at(4, 8), at(W - 5, 8), at(5, 5)]).toEqual([MIST, SHADE, SAGE]);
    expect(at(W - 5, H - 5)).toBe(SHADE);
  });
});
