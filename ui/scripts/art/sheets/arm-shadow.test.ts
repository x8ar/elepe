// @vitest-environment node
// The `arm-shadow` sheet (G3 B2, task 5.60d): one cast shadow per `arm` pose,
// the same in every state: the arm's silhouette and outline swept from offset
// (1, 1) to (2, 2) in `shade`, minus the arm itself, so it touches the arm with
// no gap. Derived from the winning `arm` sheet (a retouched one wins over the
// generated one).
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { CLEAR, INK, SHADE } from "../draw.mjs";
import { pixelHash, writePng } from "../png.mjs";
import arm from "./arm.mjs";
import armShadow from "./arm-shadow.mjs";
import { SHEETS } from "./index.mjs";
import { frameReader, itIsASheet, layout, palette } from "./testkit";

type Image = { width: number; height: number; data: Uint8Array };

const { w: ARM_W, h: ARM_H } = arm.frame(layout);
/** The shadow frame is 2 px wider and taller than the arm's, for the swept (2, 2) overhang. */
const W = ARM_W + 2;
const COUNT = arm.count;
const armImage = arm.generate(layout, palette) as Image;
const shadow = armShadow.draw(layout);
const armCanvas = arm.draw(layout);
const shadowFrame = (index: number) => frameReader(shadow, W, index);
const armFrame = (index: number) => frameReader(armCanvas, ARM_W, index);
const key = (x: number, y: number) => `${x},${y}`;
const parse = (point: string) => point.split(",").map(Number) as [number, number];
const NEIGHBOURS_8 = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]] as const;

/** The pixels of a pose's arm and the expected B2 shadow: the arm swept by (1, 1) and (2, 2), minus the arm. */
function expectedShadow(index: number) {
  const body = new Set(armFrame(index).opaque());
  const cast = new Set<string>();
  for (const point of body) {
    const [x, y] = parse(point);
    for (const k of [1, 2]) if (!body.has(key(x + k, y + k))) cast.add(key(x + k, y + k));
  }
  return { body, cast };
}

/** Number of 8-connected groups in a set of points. */
function groups(points: Set<string>) {
  const todo = new Set(points);
  let count = 0;
  while (todo.size > 0) {
    count++;
    const stack = [todo.values().next().value as string];
    todo.delete(stack[0]!);
    while (stack.length > 0) {
      const [x, y] = parse(stack.pop()!);
      for (const [dx, dy] of NEIGHBOURS_8) {
        const next = key(x + dx, y + dy);
        if (todo.delete(next)) stack.push(next);
      }
    }
  }
  return count;
}

describe("arm-shadow sheet", () => {
  itIsASheet(armShadow, {
    count: 38,
    frame: { w: 96, h: 123 },
    anchor: { x: 77, y: 22 },
    hash: "94e23be3d3cae98be3a1fb364ae4c68c02c195379ed0c3b90c3cfd10fa8c706e",
  });

  it("has one frame per arm pose, 2 px wider and taller than the arm frame, on the arm's anchor", () => {
    expect(armShadow.count).toBe(arm.count);
    expect(armShadow.frame(layout)).toEqual({ w: ARM_W + 2, h: ARM_H + 2 });
    expect(armShadow.anchor(layout)).toEqual(arm.anchor(layout));
  });

  it("is the arm's silhouette and outline swept from offset (1, 1) to (2, 2), minus the arm itself, in every pose", () => {
    for (let index = 0; index < COUNT; index++) {
      const { cast } = expectedShadow(index);
      const frame = shadowFrame(index);
      expect(new Set(frame.opaque()), `pose ${index}`).toEqual(cast);
      expect(cast.size, `pose ${index}`).toBeGreaterThan(30);
    }
  });

  it("in every pose the shadow pixels at offsets 1 and 2 are contiguous with the arm silhouette (no 1 px gap)", () => {
    for (let index = 0; index < COUNT; index++) {
      const { body } = expectedShadow(index);
      const frame = shadowFrame(index);
      const cast = new Set(frame.opaque());
      // Every arm pixel's offset-1 and offset-2 neighbours are arm or shadow: nothing is left clear between them.
      for (const point of body) {
        const [x, y] = parse(point);
        for (const k of [1, 2]) expect(body.has(key(x + k, y + k)) || cast.has(key(x + k, y + k)), `pose ${index}: ${point} + ${k}`).toBe(true);
      }
      // The arm and its shadow are as connected as the arm alone: the shadow never floats free of it.
      expect(groups(new Set([...body, ...cast])), `pose ${index}`).toBe(groups(body));
      // Each shadow pixel touches the arm or another shadow pixel that does, side by side or at a corner.
      for (const point of cast) {
        const [x, y] = parse(point);
        const near = NEIGHBOURS_8.some(([dx, dy]) => body.has(key(x + dx, y + dy)) || cast.has(key(x + dx, y + dy)));
        expect(near, `pose ${index}: ${point}`).toBe(true);
      }
    }
  });

  it("the shadow uses only the shade tone: never ink, mist or sage, and not a pixel on the arm", () => {
    for (let index = 0; index < COUNT; index++) {
      const frame = shadowFrame(index);
      expect(frame.of(SHADE).length, `pose ${index}`).toBe(frame.opaque().length);
      expect(frame.of(INK), `pose ${index}`).toEqual([]);
      const { body } = expectedShadow(index);
      for (const point of frame.opaque()) expect(body.has(point), `pose ${index}: ${point}`).toBe(false);
    }
  });

  it("is solid, with no checker: some 2 x 2 block of shade in every pose", () => {
    for (let index = 0; index < COUNT; index++) {
      const set = new Set(shadowFrame(index).opaque());
      const block = [...set].some((point) => {
        const [x, y] = parse(point);
        return set.has(key(x + 1, y)) && set.has(key(x, y + 1)) && set.has(key(x + 1, y + 1));
      });
      expect(block, `pose ${index}`).toBe(true);
    }
  });

  it("holds the overhang in the extra rows and columns, and leaves the frame's top left corner clear", () => {
    const overhang = Array.from({ length: COUNT }, (_, i) => shadowFrame(i).opaque().some((point) => {
      const [x, y] = parse(point);
      return x >= ARM_W || y >= ARM_H;
    }));
    expect(overhang.some(Boolean)).toBe(true);
    for (let index = 0; index < COUNT; index++) expect(shadowFrame(index).at(0, 0)).toBe(CLEAR);
  });

  it("is derived from the arm: a different arm gives a different shadow", () => {
    const changed: Image = { ...armImage, data: new Uint8Array(armImage.data) };
    // Frame 0, pixel (0, 0): make it opaque ink, as a retouch could; its shadow lands at (1, 1) and (2, 2).
    changed.data.set([...palette[INK]!.rgb, 255], 0);
    const [before, after] = [shadowFrame(0), frameReader(armShadow.fromArm(changed, layout), W, 0)];
    expect([before.at(1, 1), before.at(2, 2)]).toEqual([CLEAR, CLEAR]);
    expect([after.at(1, 1), after.at(2, 2)]).toEqual([SHADE, SHADE]);
  });

  it("refuses an arm image that is not one frame per pose of the pose frame", () => {
    const small: Image = { width: 10, height: 10, data: new Uint8Array(400) };
    expect(() => armShadow.fromArm(small, layout)).toThrow(/arm/);
  });

  it("is registered after the arm sheet", () => {
    const names = SHEETS.map((sheet) => sheet.name);
    expect(names.indexOf("arm-shadow")).toBe(names.indexOf("arm") + 1);
  });
});

describe("the winning arm (a retouched arm.png wins over the generated one)", () => {
  const made: string[] = [];
  afterEach(() => {
    while (made.length > 0) rmSync(made.pop()!, { recursive: true, force: true });
  });

  function bed(retouchedArm?: Image) {
    const root = mkdtempSync(join(tmpdir(), "elepe-arm-shadow-"));
    made.push(root);
    const dirs = { generated: join(root, "generated"), retouched: join(root, "retouched") };
    mkdirSync(dirs.generated);
    mkdirSync(dirs.retouched);
    if (retouchedArm) writePng(join(dirs.retouched, "arm.png"), retouchedArm);
    return dirs;
  }

  it("uses the generated arm when there is no retouch", () => {
    const image = armShadow.generate(layout, palette, bed());
    expect(pixelHash(image)).toBe(pixelHash(armShadow.generate(layout, palette)));
  });

  it("uses the retouched arm when there is one: a retouch changes the shadow", () => {
    const retouched: Image = { ...armImage, data: new Uint8Array(armImage.data) };
    retouched.data.set([...palette[INK]!.rgb, 255], 0);
    const image = armShadow.generate(layout, palette, bed(retouched)) as Image;
    expect(pixelHash(image)).not.toBe(pixelHash(armShadow.generate(layout, palette)));
    expect(image.data[(1 * image.width + 1) * 4 + 3]).toBe(255); // frame 0, pixel (1, 1): the shadow of the retouched pixel
  });

  it("names the problem when the retouched arm is the wrong size", () => {
    const wrong: Image = { width: 5, height: 5, data: new Uint8Array(100) };
    expect(() => armShadow.generate(layout, palette, bed(wrong))).toThrow(/retouched\/arm\.png is 5x5/);
  });
});
