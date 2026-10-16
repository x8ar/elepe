// @vitest-environment node
// The `arm-shadow` sheet (5.34g): the silhouette of every `arm` pose in ink,
// solid first and then as a checker, derived from the winning `arm` sheet
// (a retouched one wins over the generated one).
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { CLEAR, INK } from "../draw.mjs";
import { pixelHash, writePng } from "../png.mjs";
import arm from "./arm.mjs";
import armShadow from "./arm-shadow.mjs";
import { SHEETS } from "./index.mjs";
import { frameReader, itIsASheet, layout, palette } from "./testkit";

type Image = { width: number; height: number; data: Uint8Array };

const { w: W } = arm.frame(layout);
const COUNT = arm.count;
const armImage = arm.generate(layout, palette) as Image;
const shadow = armShadow.draw(layout);
const solid = (index: number) => frameReader(shadow, W, index);
const checker = (index: number) => frameReader(shadow, W, COUNT + index);
const armFrame = (index: number) => frameReader(armShadow.fromArm(armImage, layout), W, index);

describe("arm-shadow sheet", () => {
  itIsASheet(armShadow, {
    count: 34,
    frame: { w: 97, h: 124 },
    anchor: { x: 79, y: 22 },
    hash: "92e36abfec8fbe5a4b82a9e09ba7fc3495201a71bf468093078e491419e2a95c",
  });

  it("has 2 x (14 + m) frames: every pose solid, then every pose as a checker", () => {
    expect(armShadow.count).toBe(2 * arm.count);
    expect(armShadow.frame(layout)).toEqual(arm.frame(layout));
    expect(armShadow.anchor(layout)).toEqual(arm.anchor(layout));
  });

  it("is the silhouette of each arm pose in ink: the arm and its outline, nothing else", () => {
    const armCanvas = arm.draw(layout);
    for (let index = 0; index < COUNT; index++) {
      const body = frameReader(armCanvas, W, index).opaque();
      expect(body.length, `pose ${index}`).toBeGreaterThan(500);
      expect(solid(index).opaque(), `pose ${index}`).toEqual(body);
      expect(solid(index).of(INK).length, `pose ${index}`).toBe(body.length);
    }
  });

  it("is the same silhouette as a checker in the second half: ink where (x + y) is even, clear elsewhere", () => {
    for (let index = 0; index < COUNT; index++) {
      const full = solid(index).opaque();
      const expected = full.filter((point) => {
        const [x, y] = point.split(",").map(Number);
        return (x! + y!) % 2 === 0;
      });
      expect(checker(index).opaque(), `pose ${index}`).toEqual(expected);
      expect(expected.length).toBeGreaterThan(full.length * 0.4);
      expect(expected.length).toBeLessThan(full.length * 0.6);
    }
  });

  it("puts the checker on the device lattice after a (k, k) shift, because the anchor has the parity of armPivot", () => {
    const { armPivot } = layout.anchors;
    const anchor = armShadow.anchor(layout);
    for (const k of [1, 2, 3]) {
      for (const index of [0, 5, 13, COUNT - 1]) {
        const found = checker(index).opaque();
        expect(found.length).toBeGreaterThan(200);
        for (const point of found) {
          const [x, y] = point.split(",").map(Number);
          // Device position of the shifted shadow pixel: the anchor lands on armPivot, then (k, k).
          expect((armPivot.x - anchor.x + x! + k + (armPivot.y - anchor.y + y! + k)) % 2).toBe(0);
        }
      }
    }
  });

  it("is derived from the arm: a different arm gives a different shadow", () => {
    const changed: Image = { ...armImage, data: new Uint8Array(armImage.data) };
    // Frame 0, pixel (0, 0): make it opaque ink, as a retouch could.
    changed.data.set([...palette[INK]!.rgb, 255], 0);
    const [before, after] = [armFrame(0), frameReader(armShadow.fromArm(changed, layout), W, 0)];
    expect(before.at(0, 0)).toBe(CLEAR);
    expect(after.at(0, 0)).toBe(INK);
    expect(frameReader(armShadow.fromArm(changed, layout), W, COUNT).at(0, 0)).toBe(INK); // (0 + 0) is even
    expect(frameReader(armShadow.fromArm(changed, layout), W, COUNT).at(1, 0)).toBe(CLEAR);
  });

  it("refuses an arm image that is not 14 + m frames of the pose frame", () => {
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
    expect(image.data[3]).toBe(255); // frame 0, pixel (0, 0), is now opaque
  });

  it("names the problem when the retouched arm is the wrong size", () => {
    const wrong: Image = { width: 5, height: 5, data: new Uint8Array(100) };
    expect(() => armShadow.generate(layout, palette, bed(wrong))).toThrow(/retouched\/arm\.png is 5x5/);
  });
});
