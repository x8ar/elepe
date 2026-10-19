// @vitest-environment node
// The `arm-shadow` sheet (5.34g, reworked by 5.34o): the shadow of every `arm`
// pose while it is lifted, "lifted k = 2" frames and then "lifted k = 3"
// frames, derived from the winning `arm` sheet (a retouched one wins over the
// generated one). A 1 px gap always separates the shadow from the arm.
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

const { w: W } = arm.frame(layout);
const COUNT = arm.count;
const armImage = arm.generate(layout, palette) as Image;
const shadow = armShadow.draw(layout);
/** Frame `index` of the "lifted k" frames, k = 2 or 3. */
const lifted = (k: 2 | 3, index: number) => frameReader(shadow, W, (k === 2 ? 0 : COUNT) + index);
const armFrame = (index: number) => frameReader(armShadow.fromArm(armImage, layout), W, index);
const NEAR = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]] as const;

describe("arm-shadow sheet", () => {
  itIsASheet(armShadow, {
    count: 34,
    frame: { w: 94, h: 121 },
    anchor: { x: 77, y: 22 },
    hash: "f490cfa0b9f4e05cbfcbc6178f877bce47c7e8d43837d3db96ea2ac9c5961ded",
  });

  it("has 2 x (14 + m) frames: every pose lifted by 2, then every pose lifted by 3", () => {
    expect(armShadow.count).toBe(2 * arm.count);
    expect(armShadow.frame(layout)).toEqual(arm.frame(layout));
    expect(armShadow.anchor(layout)).toEqual(arm.anchor(layout));
  });

  it.each([2, 3] as const)("is the arm's silhouette and outline in shade, minus what the (k, k) shift would put on or next to the arm (k = %i)", (k) => {
    const armCanvas = arm.draw(layout);
    for (let index = 0; index < COUNT; index++) {
      const body = new Set(frameReader(armCanvas, W, index).opaque());
      const near = (x: number, y: number) => NEAR.some(([dx, dy]) => body.has(`${x + dx!},${y + dy!}`));
      const expected = [...body].filter((point) => {
        const [x, y] = point.split(",").map(Number);
        return !near(x! + k, y! + k);
      });
      const frame = lifted(k, index);
      expect(frame.opaque(), `pose ${index}`).toEqual(expected);
      expect(frame.of(SHADE).length, `pose ${index}`).toBe(expected.length);
      expect(expected.length, `pose ${index}`).toBeGreaterThan(30);
      expect(expected.length, `pose ${index}`).toBeLessThan(body.size);
    }
  });

  it.each([2, 3] as const)("leaves no shadow pixel on or next to the arm once the shadow is shifted by (k, k), k = %i", (k) => {
    const armCanvas = arm.draw(layout);
    for (let index = 0; index < COUNT; index++) {
      const body = new Set(frameReader(armCanvas, W, index).opaque());
      for (const point of lifted(k, index).opaque()) {
        expect(body.has(point), `pose ${index}: ${point} is part of the silhouette`).toBe(true);
        const [x, y] = point.split(",").map(Number);
        for (const [dx, dy] of NEAR) expect(body.has(`${x! + k + dx!},${y! + k + dy!}`), `pose ${index}: ${point} + ${k}`).toBe(false);
      }
    }
  });

  it("casts a longer shadow when the arm is lifted higher: k = 3 shows more than k = 2", () => {
    for (let index = 0; index < COUNT; index++) {
      expect(lifted(3, index).opaque().length, `pose ${index}`).toBeGreaterThan(lifted(2, index).opaque().length);
    }
  });

  it("is solid: the frames hold shade and nothing else (never ink), no checker", () => {
    for (let index = 0; index < COUNT; index++) {
      for (const k of [2, 3] as const) {
        const frame = lifted(k, index);
        expect(frame.of(SHADE).length).toBe(frame.opaque().length);
        expect(frame.of(INK)).toEqual([]);
        // At least one 2 x 2 block of ink: a checker has none.
        const set = new Set(frame.opaque());
        const block = frame.opaque().some((point) => {
          const [x, y] = point.split(",").map(Number);
          return set.has(`${x! + 1},${y!}`) && set.has(`${x!},${y! + 1}`) && set.has(`${x! + 1},${y! + 1}`);
        });
        expect(block, `pose ${index}, k = ${k}`).toBe(true);
      }
    }
  });

  it("is derived from the arm: a different arm gives a different shadow", () => {
    const changed: Image = { ...armImage, data: new Uint8Array(armImage.data) };
    // Frame 0, pixel (0, 0): make it opaque ink, as a retouch could; the shadow of it is shade.
    changed.data.set([...palette[INK]!.rgb, 255], 0);
    const [before, after] = [armFrame(0), frameReader(armShadow.fromArm(changed, layout), W, 0)];
    expect(before.at(0, 0)).toBe(CLEAR);
    expect(after.at(0, 0)).toBe(SHADE);
    expect(frameReader(armShadow.fromArm(changed, layout), W, COUNT).at(0, 0)).toBe(SHADE); // the k = 3 frame too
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
