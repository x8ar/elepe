// @vitest-environment node
import { describe, expect, it } from "vitest";

import { CLEAR, INK, MIST, SAGE, SHADE, circlePoints } from "../draw.mjs";
import labelRing from "./label-ring.mjs";
import { frameReader, itIsASheet, layout } from "./testkit";

const SIZE = 39;
const MID = 19;
const canvas = labelRing.draw(layout);
const { at, opaque } = frameReader(canvas, SIZE, 0);

describe("label-ring sheet", () => {
  itIsASheet(labelRing, {
    count: 1,
    frame: { w: SIZE, h: SIZE },
    anchor: { x: MID, y: MID },
    hash: "c5cdc4181dd5a46ecbbee54fe108e155733db043199ae710a2af867d3053779b",
  });

  it("has the size of the centre label layer", () => {
    expect([layout.layers.label.w, layout.layers.label.h]).toEqual([SIZE, SIZE]);
  });

  it("draws a hard ink outline on the edge of the label", () => {
    expect([at(0, MID), at(38, MID), at(MID, 0), at(MID, 38)]).toEqual([INK, INK, INK, INK]);
    for (const [dx, dy] of circlePoints(19)) {
      expect([dx, dy, at(MID + dx!, MID + dy!)]).toEqual([dx, dy, INK]);
    }
  });

  it("lights the ring inside the outline from the upper left", () => {
    expect([at(1, MID), at(MID, 1)]).toEqual([MIST, MIST]);
    expect([at(37, MID), at(MID, 37)]).toEqual([SHADE, SHADE]);
  });

  it("leaves the inside clear so that the cover shows, and the corners clear", () => {
    expect([at(10, MID), at(MID, 10), at(MID + 8, MID + 8), at(0, 0), at(38, 38)]).toEqual(
      Array(5).fill(CLEAR),
    );
  });

  it("puts a spindle in the middle", () => {
    expect([at(MID, MID), at(MID - 2, MID), at(MID, MID - 2), at(MID + 2, MID)]).toEqual([
      SAGE,
      INK,
      INK,
      INK,
    ]);
  });

  it("covers the same pixels left to right and top to bottom", () => {
    const found = new Set(opaque());
    expect(found.size).toBeGreaterThan(100);
    for (const p of found) {
      const [x, y] = p.split(",").map(Number) as [number, number];
      expect([p, found.has(`${38 - x},${y}`), found.has(`${x},${38 - y}`)]).toEqual([p, true, true]);
    }
  });
});
