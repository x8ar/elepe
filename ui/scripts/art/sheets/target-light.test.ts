// @vitest-environment node
import { describe, expect, it } from "vitest";

import { readPng } from "../png.mjs";
import targetLight from "./target-light.mjs";
import { itIsASheet, layout } from "./testkit";

const light = (state: "off" | "on") =>
  readPng(new URL(`../../../../design/art/retouched/target-light-${state}.png`, import.meta.url));

describe("target-light sheet", () => {
  itIsASheet(targetLight, {
    count: 2,
    frame: { w: 8, h: 12 },
    anchor: { x: 0, y: 0 },
    hash: "f31ede9942bc1c03785ffcc2a65b011aeff2d3662be64b5e293520df9db80da8",
  });

  it("is as large as the target light slot of the chassis", () => {
    const { targetLight: slot } = layout.layers;
    expect(targetLight.frame(layout)).toEqual({ w: slot.w, h: slot.h });
  });

  it("holds the two hand-drawn lights unchanged, off first, then on", () => {
    const sheet = targetLight.generate(layout);
    for (const [index, state] of (["off", "on"] as const).entries()) {
      const source = light(state);
      const frame = new Uint8Array(source.data.length);
      for (let y = 0; y < 12; y++) frame.set(sheet.data.subarray((y * 16 + index * 8) * 4, (y * 16 + index * 8 + 8) * 4), y * 8 * 4);
      expect([state, Array.from(frame)]).toEqual([state, Array.from(source.data)]);
    }
  });

  it("shows a lit light that is not the unlit one", () => {
    const [off, on] = [light("off"), light("on")];
    expect(Array.from(off.data)).not.toEqual(Array.from(on.data));
  });
});
