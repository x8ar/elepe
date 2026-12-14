// @vitest-environment node
// The `arm` sheet (5.34f): every pose of the tonearm drawn from geometry, in
// the order of 5.34c (33 grooves since G3 D2), one frame size and one anchor,
// and no shadow. Since G3 round 2 (R2-D12, 5.68e) it ends with one lifted frame
// for each groove pose: frame 38 + k is groove pose k with the headshell 1 px up
// and left.
import { describe, expect, it } from "vitest";

import { CLEAR, INK, MIST, createCanvas, findOrphans, getPixel, toImage } from "../draw.mjs";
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
    count: 71,
    frame: { w: 94, h: 121 },
    anchor: { x: 77, y: 22 },
    hash: "e074ae951853e4b6fc0827f22721946bf36e99d5b0a0bda9476b0bb09fc48573",
  });

  it("holds 38 poses, 33 grooves, runout, rest and three swing poses, and then the 33 lifted frames: 71 frames", () => {
    expect(poses.all).toHaveLength(33 + 1 + 1 + poses.swing.length);
    expect(poses.swing).toHaveLength(3);
    expect(poses.all).toHaveLength(38);
    expect(arm.count).toBe(poses.all.length + poses.groove.length);
    expect(arm.count).toBe(71);
  });

  it("takes its frame and its anchor from the pose frame, so every pose shares them", () => {
    expect(arm.frame(layout)).toEqual({ w: frame.w, h: frame.h });
    expect(arm.anchor(layout)).toEqual(frame.anchor);
  });

  it("holds every pose in the 5.34c order, each exactly what renderArm draws", { timeout: 60_000 }, () => {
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
    // Frame 34 (the rest) holds exactly the pixels renderArm gives: nothing is added by the sheet.
    const rest = renderArm(poses.rest, frame);
    expect(frameReader(canvas, frame.w, 34).opaque().length).toBe(rest.px.filter((tone: number) => tone !== CLEAR).length);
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

describe("the lifted frames of the arm sheet (R2-D12, 5.68e)", () => {
  const sheet = arm.draw(layout);
  const POSE_FRAMES = poses.all.length;
  const read = (index: number) => frameReader(sheet, frame.w, index);
  const keyOf = (x: number, y: number) => `${x},${y}`;
  const parse = (point: string) => point.split(",").map(Number) as [number, number];
  const AROUND = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]] as const;

  /** The number of 8-connected pieces of a set of "x,y" points. */
  function pieces(points: string[]) {
    const todo = new Set(points);
    let count = 0;
    while (todo.size > 0) {
      count++;
      const stack = [todo.values().next().value as string];
      todo.delete(stack[0]!);
      while (stack.length > 0) {
        const [x, y] = parse(stack.pop()!);
        for (const [dx, dy] of AROUND) if (todo.delete(keyOf(x + dx, y + dy))) stack.push(keyOf(x + dx, y + dy));
      }
    }
    return count;
  }

  /** The strip of the first `frames` frames of the sheet, as its own image. */
  function prefix(frames: number) {
    const canvas = createCanvas(frame.w * frames, frame.h);
    for (let y = 0; y < frame.h; y++) for (let x = 0; x < frame.w * frames; x++) canvas.px[y * canvas.width + x] = getPixel(sheet, x, y);
    return toImage(canvas, palette);
  }

  // Pin, green from the start: the 38 poses are what the maintainer approved, and lifting must leave them alone.
  it("frames 0 to 37 hold the same pixels as before (the SHA-256 of the 38-frame strip that was approved)", () => {
    expect(pixelHash(prefix(POSE_FRAMES))).toBe("54a4bb928edf4f823b9efd2df36a3c2e9a6f58c2b6413874d8f4758e6cf5636b");
  });

  it("has one lifted frame for each groove pose after the 38 poses, and frame 38 + k lifts groove pose k", { timeout: 20_000 }, () => {
    expect(arm.count - POSE_FRAMES).toBe(poses.groove.length);
    poses.groove.forEach((degrees: number, k: number) => {
      const lifted = renderArm(degrees, frame, 1);
      for (let y = 0; y < frame.h; y++) {
        for (let x = 0; x < frame.w; x++) expect(read(POSE_FRAMES + k).at(x, y), `groove ${k}: ${x},${y}`).toBe(getPixel(lifted, x, y));
      }
    });
  });

  it("keeps the pivot and the base: the pivot cap, the yoke, the stem and the counterweight are the same pixels as in the seated frame", () => {
    poses.groove.forEach((degrees: number, k: number) => {
      const base = armCells(degrees).filter((cell: { part: string; outline?: boolean }) => !cell.outline && ["cap-screw", "pivot-cap", "cap-rim", "yoke", "stem", "counterweight", "weight-groove"].includes(cell.part));
      expect(base.length).toBeGreaterThan(200);
      for (const cell of base as { x: number; y: number }[]) {
        const [x, y] = [frame.anchor.x + cell.x, frame.anchor.y + cell.y];
        expect(read(POSE_FRAMES + k).at(x, y), `groove ${k}: ${x},${y}`).toBe(read(k).at(x, y));
      }
      expect(read(POSE_FRAMES + k).at(frame.anchor.x, frame.anchor.y)).toBe(INK);
    });
  });

  it("lifts the headshell exactly 1 px up and left in every frame: the needle moves by (-1, -1) and every headshell pixel has a lifted one", () => {
    poses.groove.forEach((degrees: number, k: number) => {
      const head = armCells(degrees).filter((cell: { part: string; outline?: boolean }) => !cell.outline && ["neck", "plate", "hole", "lift", "seam", "cartridge", "guard", "needle"].includes(cell.part)) as { x: number; y: number; part: string }[];
      for (const cell of head) {
        const [x, y] = [frame.anchor.x + cell.x, frame.anchor.y + cell.y];
        expect(read(POSE_FRAMES + k).at(x - 1, y - 1), `groove ${k}: ${cell.part} ${x},${y}`).not.toBe(CLEAR);
        if (cell.part === "needle") expect(read(POSE_FRAMES + k).at(x - 1, y - 1)).toBe(MIST);
      }
    });
  });

  it("has one closed outline in every lifted frame: no pixel of the body touches a clear one, and the arm is as many pieces as the seated frame", () => {
    poses.groove.forEach((_degrees: number, k: number) => {
      const lifted = read(POSE_FRAMES + k);
      for (let y = 0; y < frame.h; y++) {
        for (let x = 0; x < frame.w; x++) {
          const tone = lifted.at(x, y);
          if (tone === CLEAR || tone === INK) continue;
          for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
            expect(lifted.at(x + dx, y + dy) !== CLEAR && x + dx >= 0 && y + dy >= 0 && x + dx < frame.w && y + dy < frame.h, `groove ${k}: ${x},${y} + ${dx},${dy}`).toBe(true);
          }
        }
      }
      expect(pieces(lifted.opaque()), `groove ${k}`).toBe(pieces(read(k).opaque()));
    });
  });

  it("differs from its seated frame at every groove pose, and from every other frame", () => {
    poses.groove.forEach((_degrees: number, k: number) => {
      expect(read(POSE_FRAMES + k).opaque().length, `groove ${k}`).toBeGreaterThan(300);
      expect(read(POSE_FRAMES + k).opaque().join("|"), `groove ${k}`).not.toBe(read(k).opaque().join("|"));
    });
  });

  it("stays inside the arm frame: the frame is the seated one, and no lifted frame reaches past the top or left extent of the seated poses", () => {
    const seatedBox = { left: Infinity, top: Infinity };
    for (let index = 0; index < POSE_FRAMES; index++) {
      for (const point of read(index).opaque()) {
        const [x, y] = parse(point);
        seatedBox.left = Math.min(seatedBox.left, x);
        seatedBox.top = Math.min(seatedBox.top, y);
      }
    }
    expect(arm.count).toBeGreaterThan(POSE_FRAMES);
    for (let index = POSE_FRAMES; index < arm.count; index++) {
      expect(read(index).opaque().length, `frame ${index}`).toBeGreaterThan(300);
      for (const point of read(index).opaque()) {
        const [x, y] = parse(point);
        expect(x >= seatedBox.left && y >= seatedBox.top, `frame ${index}: ${point}`).toBe(true);
      }
    }
  });
});
