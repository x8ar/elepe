// @vitest-environment node
import { describe, expect, it } from "vitest";

import { CLEAR, INK, MIST, SAGE, SHADE } from "../draw.mjs";
import { spindleDiameter } from "./label-ring.mjs";
import spindle from "./spindle.mjs";
import { frameReader, itIsASheet, layout } from "./testkit";

const SIZE = 5;
const canvas = spindle.draw(layout);
const { at, opaque } = frameReader(canvas, SIZE, 0);

/**
 * The cap of the `label-ring` sheet as it was in frame 0 before the caps left the rings (G3 round 3, R3-2), recorded
 * from that sheet before it was edited (`apply-progress.md`, 5.72a). `#` ink, `m` mist, `s` sage, `o` shade, `.` clear.
 */
const TODAYS_CAP = [".###.", "#mms#", "#mso#", "#soo#", ".###."];
const LETTERS = new Map([[INK, "#"], [MIST, "m"], [SAGE, "s"], [SHADE, "o"], [CLEAR, "."]]);
const rows = () => Array.from({ length: SIZE }, (_, y) => Array.from({ length: SIZE }, (_v, x) => LETTERS.get(at(x, y))).join(""));

describe("spindle sheet", () => {
  itIsASheet(spindle, {
    count: 1,
    frame: { w: SIZE, h: SIZE },
    anchor: { x: 2, y: 2 },
    hash: "b99799cd58301cf3d0862b7dcf77832f573ccf54b9263ed6e361a7922e5b61ed",
  });

  it("the spindle is today's cap: its 5 x 5 pixels equal those recorded from label-ring frame 0, and spindleDiameter(39) is 5", () => {
    expect(spindleDiameter(layout.layers.label.w)).toBe(5);
    expect([canvas.width, canvas.height]).toEqual([SIZE, SIZE]);
    expect(rows()).toEqual(TODAYS_CAP);
  });

  it("is in four tones and clear: 12 ink, 3 shade, 3 sage, 3 mist and the 4 clear corners", () => {
    const count = (tone: number) => canvas.px.filter((v: number) => v === tone).length;
    expect([INK, SHADE, SAGE, MIST, CLEAR].map(count)).toEqual([12, 3, 3, 3, 4]);
    expect(opaque()).toHaveLength(21);
  });

  it("sits on the middle of its frame, which is the anchor: lit on the upper left, shaded on the lower right, outlined in ink", () => {
    expect(spindle.anchor(layout)).toEqual({ x: 2, y: 2 });
    expect([at(2, 2), at(1, 1), at(3, 3)]).toEqual([SAGE, MIST, SHADE]);
    // the outline: every opaque pixel on the frame's edge is ink, and it is the same top and bottom
    expect([at(0, 2), at(4, 2), at(2, 0), at(2, 4)]).toEqual([INK, INK, INK, INK]);
    for (let x = 0; x < SIZE; x++) expect([x, at(x, 0)]).toEqual([x, at(x, 4)]);
  });

  it("is the layer the layout puts on the spindle anchor: 5 x 5 at (76, 130), the record's own middle at (78, 132)", () => {
    const { w, h } = spindle.frame(layout);
    const { x, y } = spindle.anchor(layout);
    expect([layout.anchors.spindle.x - x, layout.anchors.spindle.y - y, w, h]).toEqual([76, 130, 5, 5]);
  });

  it("is deterministic: two draws are the same pixels", () => {
    expect(Array.from(spindle.draw(layout).px)).toEqual(Array.from(canvas.px));
  });
});
