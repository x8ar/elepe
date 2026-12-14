// @vitest-environment node
import { describe, expect, it } from "vitest";

import { MIST } from "../draw.mjs";
import chassis from "./chassis.mjs";
import displayFrame from "./display-frame.mjs";
import { frameReader, itIsASheet, layout } from "./testkit";

const W = 180;
const H = 40;
const canvas = displayFrame.draw(layout);
const chassisCanvas = chassis.draw(layout);
const { opaque, at } = frameReader(canvas, W, 0);

describe("display-frame sheet", () => {
  itIsASheet(displayFrame, {
    count: 1,
    frame: { w: W, h: H },
    anchor: { x: 0, y: 0 },
    hash: "a8727f188fc8b0df1d5eb5b299e21c6685d0ce7eacaaab1a9f71ff183b1ea495",
  });

  it("has the size of the display layer", () => {
    expect([layout.layers.display.w, layout.layers.display.h]).toEqual([W, H]);
  });

  it("is two mist glints, top left and bottom right, 10 pixels each", () => {
    const found = opaque();
    expect(found).toHaveLength(20);
    for (const p of found) expect([p, at(...(p.split(",").map(Number) as [number, number]))]).toEqual([p, MIST]);
    const [left, right] = [found.filter((p) => Number(p.split(",")[0]) < 20), found.filter((p) => Number(p.split(",")[0]) > 150)];
    expect([left.length, right.length]).toEqual([10, 10]);
    expect([at(2, 2), at(5, 2), at(2, 5), at(W - 3, H - 3)]).toEqual([MIST, MIST, MIST, MIST]);
  });

  it("lies on the glints the chassis already draws", () => {
    const { display } = layout.layers;
    for (const p of opaque()) {
      const [x, y] = p.split(",").map(Number) as [number, number];
      expect(chassisCanvas.px[(display.y + y) * chassisCanvas.width + display.x + x]).toBe(MIST);
    }
  });

  it("keeps clear of the live text", () => {
    const { display } = layout.layers;
    const texts = [layout.text.title, layout.text.line, layout.text.progress];
    for (const p of opaque()) {
      const [x, y] = p.split(",").map(Number) as [number, number];
      for (const t of texts) {
        const inside = x + display.x >= t.x && x + display.x < t.x + t.w && y + display.y >= t.y && y + display.y < t.y + t.h;
        expect([p, inside]).toEqual([p, false]);
      }
    }
  });
});
