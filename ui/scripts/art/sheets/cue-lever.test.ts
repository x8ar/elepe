// @vitest-environment node
// The `cue-lever` sheet (5.34i): the cueing lever in the `cueLever` layer, two
// frames, down then up. A dark stick with a light knob at its tip, at least 2
// px thick plus an outline, out of the lower-right rim of the arm base: down it
// lies along the rim, up it stands clear of it.
import { describe, expect, it } from "vitest";

import { CLEAR, INK, MIST, SAGE, SHADE, getPixel } from "../draw.mjs";
import cueLever from "./cue-lever.mjs";
import { SHEETS } from "./index.mjs";
import { frameReader, itIsASheet, layout } from "./testkit";

const { cueLever: layer, armBase } = layout.layers;
const { armPivot } = layout.anchors;
const canvas = cueLever.draw(layout);
const [W, H] = [layer.w, layer.h];
const NEAR = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;

type Pixel = { x: number; y: number; tone: number };
/** The pixels of one frame (0 down, 1 up). */
const frame = (index: number): Pixel[] => {
  const out: Pixel[] = [];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) out.push({ x, y, tone: getPixel(canvas, index * W + x, y) });
  return out;
};
const [down, up] = [frame(0), frame(1)];
/** Distance from the pivot of the arm, in device pixels, of a pixel of the frame. */
const fromPivot = (p: { x: number; y: number }) => Math.hypot(layer.x + p.x - armPivot.x, layer.y + p.y - armPivot.y);
const centroid = (list: Pixel[]) => ({ x: list.reduce((s, p) => s + p.x, 0) / list.length, y: list.reduce((s, p) => s + p.y, 0) / list.length });
const of = (pixels: Pixel[], tone: number) => pixels.filter((p) => p.tone === tone);

describe("cue-lever sheet", () => {
  itIsASheet(cueLever, {
    count: 2,
    frame: { w: 11, h: 16 },
    anchor: { x: 0, y: 0 },
    hash: "c8ab933a31adaa567575379a57c3c4776b1c7e00e866da4e74b11b539f16cc62",
  });

  it("is as large as the cueLever layer of the layout", () => {
    expect(cueLever.frame(layout)).toEqual({ w: layer.w, h: layer.h });
    expect([layer.w, layer.h]).toEqual([11, 16]);
  });

  it("is registered", () => {
    expect(SHEETS.map((sheet) => sheet.name)).toContain("cue-lever");
  });

  it("has two frames that are not the same picture", () => {
    expect(frameReader(canvas, W, 0).opaque()).not.toEqual(frameReader(canvas, W, 1).opaque());
    expect(down.filter((p) => p.tone !== CLEAR).length).toBeGreaterThan(40);
    expect(up.filter((p) => p.tone !== CLEAR).length).toBeGreaterThan(40);
  });

  it.each([["down", down], ["up", up]] as const)("uses the four tones in the %s frame", (_name, pixels) => {
    for (const tone of [INK, SHADE, SAGE, MIST]) expect(of(pixels, tone).length, `tone ${tone}`).toBeGreaterThanOrEqual(3);
  });
});

describe.each([["down", down], ["up", up]] as const)("the stick in the %s frame", (_name, pixels) => {
  const at = (x: number, y: number) => getPixel(canvas, (_name === "down" ? 0 : 1) * W + x, y);

  it("is a dark stick at least 2 px thick, in a body that is not a one pixel line, outlined in ink", () => {
    const body = of(pixels, SHADE);
    expect(body.length).toBeGreaterThanOrEqual(8);
    const thick = body.filter(
      (p) => (at(p.x + 1, p.y) === SHADE || at(p.x - 1, p.y) === SHADE) && (at(p.x, p.y + 1) === SHADE || at(p.x, p.y - 1) === SHADE),
    );
    expect(thick.length / body.length).toBeGreaterThan(0.6);
    // The outline closes the stick: no pixel of it touches clear space.
    for (const p of body) for (const [dx, dy] of NEAR) expect(at(p.x + dx, p.y + dy), `${p.x + dx},${p.y + dy}`).not.toBe(CLEAR);
  });

  it("has a light knob at its tip: mist, round, lighter than the stick, with an ink outline", () => {
    const knob = of(pixels, MIST);
    expect(knob.length).toBeGreaterThanOrEqual(8);
    const [cx, cy] = [centroid(knob).x, centroid(knob).y];
    for (const p of knob) expect(Math.hypot(p.x - cx, p.y - cy)).toBeLessThanOrEqual(2.6);
    // Closed by ink (or by its own shading) on every side it faces the chassis.
    for (const p of knob) for (const [dx, dy] of NEAR) expect(at(p.x + dx, p.y + dy), `${p.x + dx},${p.y + dy}`).not.toBe(CLEAR);
    // The stick is dark: the knob is at the far end of it from the hinge.
    const hinge = centroid(of(pixels, SAGE));
    const stick = centroid(of(pixels, SHADE));
    expect(Math.hypot(cx - hinge.x, cy - hinge.y)).toBeGreaterThan(Math.hypot(stick.x - hinge.x, stick.y - hinge.y));
  });

  it("comes out of the lower-right rim of the arm base: the hinge is on the rim, below and to the right of the pivot", () => {
    const hinge = centroid(of(pixels, SAGE));
    const [dx, dy] = [layer.x + hinge.x - armPivot.x, layer.y + hinge.y - armPivot.y];
    expect(Math.hypot(dx, dy)).toBeGreaterThan(armBase.w / 2 - 5);
    expect(Math.hypot(dx, dy)).toBeLessThan(armBase.w / 2 + 1);
    expect(dx).toBeGreaterThan(8);
    expect(dy).toBeGreaterThan(8);
  });
});

describe("down and up", () => {
  it("lies along the rim down and stands clear of it up: the up knob is further from the pivot", () => {
    const [downKnob, upKnob] = [centroid(of(down, MIST)), centroid(of(up, MIST))];
    expect(fromPivot(upKnob) - fromPivot(downKnob)).toBeGreaterThan(3);
    // Down, the stick is within the rim band (on the base); up, its far end is clear of the disc.
    for (const p of of(down, SHADE)) expect(fromPivot(p), `${p.x},${p.y}`).toBeLessThan(armBase.w / 2 + 2.5);
    expect(Math.max(...of(up, SHADE).map(fromPivot))).toBeGreaterThan(armBase.w / 2 + 2);
  });

  it("keeps the same hinge in both frames", () => {
    expect(of(down, SAGE).filter((p) => of(up, SAGE).some((q) => q.x === p.x && q.y === p.y)).length).toBeGreaterThanOrEqual(3);
  });
});
