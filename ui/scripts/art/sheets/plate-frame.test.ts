// @vitest-environment node
import { describe, expect, it } from "vitest";

import { MIST } from "../draw.mjs";
import chassis from "./chassis.mjs";
import plateFrame from "./plate-frame.mjs";
import { frameReader, itIsASheet, layout } from "./testkit";

const W = 46;
const H = 16;
const canvas = plateFrame.draw(layout);
const chassisCanvas = chassis.draw(layout);
const { opaque, at } = frameReader(canvas, W, 0);
const points = () => opaque().map((p) => p.split(",").map(Number) as [number, number]);

describe("plate-frame sheet", () => {
  itIsASheet(plateFrame, {
    count: 1,
    frame: { w: W, h: H },
    anchor: { x: 0, y: 0 },
    hash: "16bfc33a658ecacbcf3d3d51d3c491dafac4ff13a5f8973c0ce8b2651ddb718a",
  });

  it("is as large as the speedPlate layer, one frame, anchor 0, 0", () => {
    expect([layout.layers.speedPlate.w, layout.layers.speedPlate.h]).toEqual([W, H]);
    expect(plateFrame.count).toBe(1);
    expect(plateFrame.frame(layout)).toEqual({ w: 46, h: 16 });
  });

  it("is two mist glints, top left and bottom right, 6 pixels each, and nothing else", () => {
    const found = points();
    expect(found).toHaveLength(12);
    for (const [x, y] of found) expect([x, y, at(x, y)]).toEqual([x, y, MIST]);
    expect(found.filter(([x]) => x < 20)).toHaveLength(6);
    expect(found.filter(([x]) => x > 30)).toHaveLength(6);
    // Rows of 3, 2 and 1 from (2, 2); rows of 1, 2 and 3 ending at (43, 13).
    expect([at(2, 2), at(3, 2), at(4, 2), at(2, 3), at(3, 3), at(2, 4)]).toEqual(Array(6).fill(MIST));
    expect([at(43, 11), at(42, 12), at(43, 12), at(41, 13), at(42, 13), at(43, 13)]).toEqual(Array(6).fill(MIST));
  });

  it("lies on the glints the chassis draws, pixel for pixel", () => {
    const { speedPlate } = layout.layers;
    const onChassis = (x: number, y: number) => chassisCanvas.px[(speedPlate.y + y) * chassisCanvas.width + speedPlate.x + x];
    for (const [x, y] of points()) expect([x, y, onChassis(x, y)]).toEqual([x, y, MIST]);
    // And the other way: every mist pixel the chassis has inside the plate's glass is a frame pixel.
    const glints = new Set(opaque());
    for (let y = 1; y < H - 2; y++) {
      for (let x = 1; x < W - 2; x++) if (onChassis(x, y) === MIST) expect([x, y, glints.has(`${x},${y}`)]).toEqual([x, y, true]);
    }
  });

  it("occupies glass rows 1 to 3 and 10 to 12, so it never touches the text rows 4 to 8", () => {
    // The glass starts one pixel inside the plate's outline, so glass row n is frame row n + 1.
    const glassRows = new Set(points().map(([, y]) => y - 1));
    expect([...glassRows].sort((a, b) => a - b)).toEqual([1, 2, 3, 10, 11, 12]);
  });
});

describe("plate-frame sheet, from the layout", () => {
  it("takes its size from the speedPlate layer", () => {
    const wider = structuredClone(layout);
    wider.layers.speedPlate.w = 50;
    expect(plateFrame.frame(wider)).toEqual({ w: 50, h: 16 });
  });
});
