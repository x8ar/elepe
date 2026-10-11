// @vitest-environment node
import { describe, expect, it } from "vitest";

import { MIST, SAGE, SHADE } from "../draw.mjs";
import chassis from "./chassis.mjs";
import { STROBE_DOTS, strobeDotCentres } from "./parts.mjs";
import strobe from "./strobe.mjs";
import { frameReader, itIsASheet, layout } from "./testkit";

const SIZE = 137;
const MID = 68;
const canvas = strobe.draw(layout);
const chassisCanvas = chassis.draw(layout);
const centres: number[][] = strobeDotCentres();

const xy = (p: string) => p.split(",").map(Number) as [number, number];
/** The tone of the chassis at the place where a pixel of the sheet lands. */
const under = (x: number, y: number) => {
  const { platter } = layout.layers;
  return chassisCanvas.px[(platter.y + y) * chassisCanvas.width + platter.x + x];
};

/** The four pixels of a 2 by 2 dot, as "x,y". */
const dotPixels = ([dx, dy]: number[]) =>
  [-0.5, 0.5].flatMap((oy) => [-0.5, 0.5].map((ox) => `${MID + dx! + ox!},${MID + dy! + oy!}`));

/** Indices of the lit dots of a frame; every dot must be one tone. */
const lit = (frame: number) => {
  const { at } = frameReader(canvas, SIZE, frame);
  return centres.flatMap((centre, k) => {
    const tones = new Set(dotPixels(centre).map((p) => at(...xy(p))));
    expect(tones.size).toBe(1);
    return tones.has(MIST) ? [k] : [];
  });
};

const shifted = (dots: number[]) => dots.map((k) => (k + 1) % STROBE_DOTS).sort((a, b) => a - b);

describe("strobe sheet", () => {
  itIsASheet(strobe, {
    count: 6,
    frame: { w: SIZE, h: SIZE },
    anchor: { x: MID, y: MID },
    hash: "bb29d08d8a6a2aa913db4e3429763667fcb85dc31dcb5217191853df9fe2e4f4",
  });

  it("redraws the 36 dots of the chassis, each 2 by 2, on the same pixels", () => {
    expect(centres).toHaveLength(STROBE_DOTS);
    const { at } = frameReader(canvas, SIZE, 0);
    for (const centre of centres) {
      for (const pixel of dotPixels(centre)) {
        const [x, y] = xy(pixel);
        expect([pixel, [MIST, SAGE].includes(at(x, y))]).toEqual([pixel, true]);
        expect([pixel, under(x, y)]).toEqual([pixel, MIST]);
      }
    }
  });

  it("repaints the rim band under the dots with the chassis band tone", () => {
    const dots = new Set(centres.flatMap(dotPixels));
    for (let frame = 0; frame < 6; frame++) {
      const { opaque, at } = frameReader(canvas, SIZE, frame);
      const band = opaque().filter((p) => !dots.has(p));
      expect(band.length).toBeGreaterThan(900);
      for (const p of band) {
        const [x, y] = xy(p);
        expect([p, at(x, y), under(x, y)]).toEqual([p, SHADE, SHADE]);
      }
    }
  });

  it("lights two dots in every six, and each frame moves the pattern on by one dot", () => {
    expect(lit(0)).toEqual(centres.map((_, k) => k).filter((k) => k % 6 < 2));
    for (let frame = 1; frame < 6; frame++) expect(lit(frame)).toEqual(shifted(lit(frame - 1)));
    expect(shifted(lit(5))).toEqual(lit(0));
  });

  it("draws the same pixels in every frame; only the tone of a dot changes", () => {
    const shape = (frame: number) => frameReader(canvas, SIZE, frame).opaque();
    for (let frame = 1; frame < 6; frame++) expect(shape(frame)).toEqual(shape(0));
  });
});
