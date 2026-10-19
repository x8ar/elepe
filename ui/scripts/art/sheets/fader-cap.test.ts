// @vitest-environment node
// The `fader-cap` sheet (5.34v): the cap of the volume fader, 9 x 13, anchored
// at its centre pixel (4, 6), two frames: idle, then held (shown while it is
// dragged: the ribs move one row). An `ink` outline, a `shade` body, `sage`
// ribs and a `mist` line across the middle, as in the approved sketch.
import { describe, expect, it } from "vitest";

import { CLEAR, INK, MIST, SAGE, SHADE, getPixel } from "../draw.mjs";
import { CAP } from "../layout.mjs";
import faderCap from "./fader-cap.mjs";
import { SHEETS } from "./index.mjs";
import { frameReader, itIsASheet, layout } from "./testkit";

const canvas = faderCap.draw(layout);
const [W, H] = [9, 13];
/** The tone of each row of a frame across the body (columns 1 to 7), or "mixed". */
const bodyRow = (frame: number, y: number) => {
  const tones = new Set<number>();
  for (let x = 1; x <= 7; x++) tones.add(getPixel(canvas, frame * W + x, y));
  return tones.size === 1 ? [...tones][0] : "mixed";
};
const rows = (frame: number) => Array.from({ length: H }, (_, y) => bodyRow(frame, y));

const IDLE_RIBS = [2, 4, 8, 10];
const HELD_RIBS = [3, 5, 9, 11];

describe("fader-cap sheet", () => {
  itIsASheet(faderCap, {
    count: 2,
    frame: { w: 9, h: 13 },
    anchor: { x: 4, y: 6 },
    hash: "a3beae5b3557ca8ba3680c577f0c0caf849ba6d2ade959b81f379cee3c5215aa",
  });

  it("is the size and anchor the layout's cap rule uses, and is registered", () => {
    expect(faderCap.frame(layout)).toEqual({ w: CAP.w, h: CAP.h });
    expect(faderCap.anchor(layout)).toEqual(CAP.anchor);
    expect(SHEETS.map((sheet: { name: string }) => sheet.name)).toContain("fader-cap");
  });

  it("is opaque in every pixel of both frames: a solid cap, no holes", () => {
    for (const frame of [0, 1]) expect(frameReader(canvas, W, frame).opaque()).toHaveLength(W * H);
    for (const frame of [0, 1]) for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) expect(getPixel(canvas, frame * W + x, y)).not.toBe(CLEAR);
  });

  it.each([0, 1])("outlines frame %i in ink all round", (frame) => {
    const at = (x: number, y: number) => getPixel(canvas, frame * W + x, y);
    for (let x = 0; x < W; x++) expect([at(x, 0), at(x, H - 1)]).toEqual([INK, INK]);
    for (let y = 0; y < H; y++) expect([at(0, y), at(W - 1, y)]).toEqual([INK, INK]);
  });

  it("draws the idle frame by row: shade body, sage ribs on rows 2, 4, 8 and 10, a mist line on row 6", () => {
    expect(rows(0)).toEqual([INK, SHADE, SAGE, SHADE, SAGE, SHADE, MIST, SHADE, SAGE, SHADE, SAGE, SHADE, INK]);
    for (const y of IDLE_RIBS) expect(bodyRow(0, y)).toBe(SAGE);
  });

  it("draws the held frame with the ribs moved one row down and the mist line where it was", () => {
    expect(rows(1)).toEqual([INK, SHADE, SHADE, SAGE, SHADE, SAGE, MIST, SHADE, SHADE, SAGE, SHADE, SAGE, INK]);
    for (const y of HELD_RIBS) expect(bodyRow(1, y)).toBe(SAGE);
  });

  it("marks the middle: the mist line is on the anchor row, seven wide, and every row is symmetric about the anchor column", () => {
    for (const frame of [0, 1]) {
      const at = (x: number, y: number) => getPixel(canvas, frame * W + x, y);
      const line = Array.from({ length: W }, (_, x) => at(x, CAP.anchor.y));
      expect(line).toEqual([INK, MIST, MIST, MIST, MIST, MIST, MIST, MIST, INK]);
      for (let y = 0; y < H; y++) for (let dx = 1; dx <= 4; dx++) expect(at(CAP.anchor.x - dx, y), `frame ${frame} row ${y}`).toBe(at(CAP.anchor.x + dx, y));
    }
  });

  it("differs between the frames only in the rib rows", () => {
    const differing = new Set<number>();
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) if (getPixel(canvas, x, y) !== getPixel(canvas, W + x, y)) differing.add(y);
    }
    expect([...differing]).toEqual([2, 3, 4, 5, 8, 9, 10, 11]);
  });

  it("uses all four tones in each frame, and has no disabled frame", () => {
    for (const frame of [0, 1]) {
      const tones = new Set(frameReader(canvas, W, frame).opaque().map((key) => getPixel(canvas, frame * W + Number(key.split(",")[0]), Number(key.split(",")[1]))));
      expect([...tones].sort()).toEqual([INK, SHADE, SAGE, MIST].sort());
    }
    expect(faderCap.count).toBe(2);
  });
});

describe("the fader-cap sheet against the layout", () => {
  it("fits the slot's travel: centred on the slot row, inside the volume block at 0 and 100", () => {
    const { volume, volumeSlot } = layout.layers;
    const centreRow = volumeSlot.y + 1;
    expect(centreRow - CAP.anchor.y).toBe(239);
    expect(volume.y).toBeLessThanOrEqual(centreRow - CAP.anchor.y);
    expect(volume.y + volume.h).toBeGreaterThanOrEqual(centreRow - CAP.anchor.y + CAP.h);
  });
});
