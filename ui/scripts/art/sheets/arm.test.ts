// @vitest-environment node
// The `arm` sheet (5.34f): every pose of the tonearm drawn from geometry, in
// the order of 5.34c, one frame size and one anchor, and no shadow.
import { describe, expect, it } from "vitest";

import { CLEAR, INK, MIST, findOrphans, getPixel, toImage } from "../draw.mjs";
import { pixelHash } from "../png.mjs";
import { armCanvas, armCells, armPoses, poseFrame, renderArm } from "../tonearm.mjs";
import arm from "./arm.mjs";
import { SHEETS } from "./index.mjs";
import { frameReader, itIsASheet, layout, palette } from "./testkit";

const poses = armPoses(layout);
const frame = poseFrame(layout);
const image = arm.generate(layout, palette);

describe("arm sheet", () => {
  itIsASheet(arm, {
    count: 17,
    frame: { w: 97, h: 122 },
    anchor: { x: 79, y: 22 },
    hash: "7ad312d188ab95af6d02d849aeeb6c8482958f5d9d5034c89299c026dbdb3295",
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

  it("keeps the half-tone on the counterweight alone: elsewhere a pixel differs from the drawn arm only where it was an orphan", () => {
    for (const degrees of poses.all) {
      const drawn = armCanvas(degrees, frame);
      const done = renderArm(degrees, frame);
      const weight = new Set(
        armCells(degrees)
          .filter((cell: { part: string }) => cell.part === "counterweight")
          .map((cell: { x: number; y: number }) => (frame.anchor.y + cell.y) * frame.w + frame.anchor.x + cell.x),
      );
      const orphans = new Set<number>();
      for (const tone of [1, 2, 3]) for (const [x = 0, y = 0] of findOrphans(drawn, tone)) orphans.add(y * frame.w + x);
      for (let i = 0; i < drawn.px.length; i++) {
        if (weight.has(i) || drawn.px[i] === done.px[i]) continue;
        expect(orphans.has(i), `${degrees}: ${i % frame.w},${Math.floor(i / frame.w)}`).toBe(true);
      }
    }
  });

  it("does change the counterweight: its half-tone checker is there", () => {
    let changed = 0;
    for (const degrees of poses.all) {
      const [drawn, done] = [armCanvas(degrees, frame), renderArm(degrees, frame)];
      for (const cell of armCells(degrees).filter((c: { part: string }) => c.part === "counterweight")) {
        const i = (frame.anchor.y + cell.y) * frame.w + frame.anchor.x + cell.x;
        if (drawn.px[i] !== done.px[i]) changed++;
      }
    }
    expect(changed).toBeGreaterThan(30);
  });

  it("keeps the needle, two mist pixels, at every pose including the diagonal ones", () => {
    for (const degrees of poses.all) {
      const done = renderArm(degrees, frame);
      const needle = armCells(degrees).filter((cell: { part: string }) => cell.part === "needle");
      expect(needle, `${degrees}`).toHaveLength(2);
      for (const cell of needle) expect(getPixel(done, frame.anchor.x + cell.x, frame.anchor.y + cell.y)).toBe(MIST);
    }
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
