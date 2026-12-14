// @vitest-environment node
// The `arm` sheet (5.34f): every pose of the tonearm drawn from geometry, in
// the order of 5.34c, one frame size and one anchor, and no shadow.
import { describe, expect, it } from "vitest";

import { CLEAR, INK, getPixel, toImage } from "../draw.mjs";
import { pixelHash } from "../png.mjs";
import { armPoses, poseFrame, renderArm } from "../tonearm.mjs";
import arm from "./arm.mjs";
import { SHEETS } from "./index.mjs";
import { frameReader, itIsASheet, layout, palette } from "./testkit";

const poses = armPoses(layout);
const frame = poseFrame(layout);
const image = arm.generate(layout, palette);

describe("arm sheet", () => {
  itIsASheet(arm, {
    count: 17,
    frame: { w: 95, h: 121 },
    anchor: { x: 77, y: 22 },
    hash: "2af152b232a03a154422d8dec56579e3a5332c6028a00109e223994fcaeed739",
  });

  it("has 14 + m frames, m being the swing poses", () => {
    expect(arm.count).toBe(14 + poses.swing.length);
    expect(arm.count).toBe(poses.all.length);
  });

  it("takes its frame and its anchor from the pose frame, so every pose shares them", () => {
    expect(arm.frame(layout)).toEqual({ w: frame.w, h: frame.h });
    expect(arm.anchor(layout)).toEqual(frame.anchor);
  });

  it("holds every pose in the 5.34c order, each exactly what renderArm draws", () => {
    const sheet = arm.draw(layout);
    poses.all.forEach((degrees: number, index: number) => {
      const expected = renderArm(degrees, frame);
      const reader = frameReader(sheet, frame.w, index);
      for (let y = 0; y < frame.h; y++) {
        for (let x = 0; x < frame.w; x++) expect(reader.at(x, y), `${degrees}: ${x},${y}`).toBe(getPixel(expected, x, y));
      }
    });
  });

  it("puts the ink screw of the pivot cap on the anchor in every frame", () => {
    const sheet = arm.draw(layout);
    for (let index = 0; index < arm.count; index++) {
      expect(frameReader(sheet, frame.w, index).at(frame.anchor.x, frame.anchor.y)).toBe(INK);
    }
  });

  it("differs from frame to frame: no two poses are the same picture", () => {
    const sheet = arm.draw(layout);
    const rows = Array.from({ length: arm.count }, (_, index) => frameReader(sheet, frame.w, index).opaque().join("|"));
    expect(new Set(rows).size).toBe(arm.count);
  });

  it("draws no shadow: every opaque pixel belongs to the arm or its outline, and the corners of the frame are clear", () => {
    const canvas = arm.draw(layout);
    for (const [x, y] of [[0, 0], [frame.w - 1, frame.h - 1]] as const) expect(getPixel(canvas, x, y)).toBe(CLEAR);
    // Frame 14 (the rest) holds exactly the pixels renderArm gives: nothing is added by the sheet.
    const rest = renderArm(poses.rest, frame);
    expect(frameReader(canvas, frame.w, 13).opaque().length).toBe(rest.px.filter((tone: number) => tone !== CLEAR).length);
  });

  it("is an image the size of its row of frames", () => {
    expect([image.width, image.height]).toEqual([frame.w * arm.count, frame.h]);
    expect(pixelHash(toImage(arm.draw(layout), palette))).toBe(pixelHash(image));
  });

  it("is registered as the first of the arm sheets", () => {
    const names = SHEETS.map((sheet) => sheet.name);
    expect(names.slice(names.indexOf("arm"), names.indexOf("arm") + 4)).toEqual(["arm", "arm-shadow", "arm-base", "cue-lever"]);
  });
});
