// @vitest-environment node
// The `arm-shadow` sheet (G3 B2, task 5.60d): one cast shadow per `arm` pose,
// the arm's silhouette and outline swept from offset (1, 1) to (2, 2) in
// `shade`, minus the arm itself, so it touches the arm with no gap. Since G3
// round 2 (R2-D6 and R2-D12, 5.68e) it has two more sets of 33 frames, one per
// groove pose: the float (frames 38 to 70, the stretched shadow under the seated
// arm: swept by offsets 1 to 3 minus the seated arm) and the needle up (frames
// 71 to 103, the ground shadow under the lifted arm: the seated silhouette swept
// by offsets 0 to 2 minus the lifted arm, "A3 faithful"). Derived from the
// winning `arm` sheet (a retouched one wins over the generated one).
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { CLEAR, INK, SHADE, createCanvas, toImage } from "../draw.mjs";
import { pixelHash, writePng } from "../png.mjs";
import arm from "./arm.mjs";
import armShadow from "./arm-shadow.mjs";
import { armPoses } from "../tonearm.mjs";
import { SHEETS } from "./index.mjs";
import { frameReader, itIsASheet, layout, palette } from "./testkit";

type Image = { width: number; height: number; data: Uint8Array };

const { w: ARM_W, h: ARM_H } = arm.frame(layout);
/** The shadow frame is 3 px wider and taller than the arm's, for the largest swept offset, (3, 3), of a float frame (the seated and needle-up frames use 2). */
const W = ARM_W + 3;
const H = ARM_H + 3;
/** The 38 poses, then the float set (frame 38 + k, groove pose k) and then the needle-up set (frame 71 + k). */
const POSES = armPoses(layout).all.length;
const LIFTED = armPoses(layout).groove.length;
const FLOAT = POSES;
const UP = POSES + LIFTED;
const COUNT = POSES + 2 * LIFTED;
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

/**
 * The seated arm, the lifted arm and the two expected shadows of groove pose
 * `pose`: the float, the seated arm swept by (1, 1), (2, 2) and (3, 3) minus the
 * seated arm; and the needle-up ground shadow, the seated arm swept by (0, 0),
 * (1, 1) and (2, 2) minus the lifted arm.
 */
function expectedLifted(pose: number) {
  const seated = new Set(armFrame(pose).opaque());
  const lifted = new Set(armFrame(POSES + pose).opaque());
  const sweep = (offsets: number[], minus: Set<string>) => {
    const cast = new Set<string>();
    for (const point of seated) {
      const [x, y] = parse(point);
      for (const k of offsets) if (!minus.has(key(x + k, y + k))) cast.add(key(x + k, y + k));
    }
    return cast;
  };
  return { seated, lifted, float: sweep([1, 2, 3], seated), up: sweep([0, 1, 2], lifted) };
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
    count: 104,
    frame: { w: 97, h: 124 },
    anchor: { x: 77, y: 22 },
    hash: "267640fe1085200d0a046dd0feaf37b1efaf7e7550c6932e5b83778f52abeae1",
  });

  it("has 104 frames, the 38 poses, the 33 float frames and the 33 needle-up frames, 3 px wider and taller than the arm frame, on the arm's anchor", () => {
    expect(arm.count).toBe(POSES + LIFTED);
    expect(armShadow.count).toBe(POSES + 2 * LIFTED);
    expect(armShadow.count).toBe(104);
    expect(armShadow.frame(layout)).toEqual({ w: ARM_W + 3, h: ARM_H + 3 });
    expect(armShadow.frame(layout)).toEqual({ w: 97, h: 124 });
    expect(armShadow.anchor(layout)).toEqual(arm.anchor(layout));
  });

  it("frames 0 to 37 are the arm's silhouette and outline swept from offset (1, 1) to (2, 2), minus the arm itself, in every pose", () => {
    for (let index = 0; index < POSES; index++) {
      const { cast } = expectedShadow(index);
      const frame = shadowFrame(index);
      expect(new Set(frame.opaque()), `pose ${index}`).toEqual(cast);
      expect(cast.size, `pose ${index}`).toBeGreaterThan(30);
    }
  });

  // Pin, green from the start: the maintainer approved these 38 frames, and the larger cell must not change them.
  it("frames 0 to 37 hold the same shadow pixels as before, in the larger cell: the SHA-256 of the 96 x 123 cells that were approved", () => {
    const old = createCanvas(96 * POSES, 123);
    for (let index = 0; index < POSES; index++) {
      for (let y = 0; y < 123; y++) for (let x = 0; x < 96; x++) old.px[y * old.width + index * 96 + x] = shadowFrame(index).at(x, y);
      for (let y = 0; y < H; y++) expect(shadowFrame(index).at(96, y), `pose ${index}: column 96`).toBe(CLEAR);
      for (let x = 0; x < W; x++) expect(shadowFrame(index).at(x, 123), `pose ${index}: row 123`).toBe(CLEAR);
    }
    expect(pixelHash(toImage(old, palette))).toBe("94e23be3d3cae98be3a1fb364ae4c68c02c195379ed0c3b90c3cfd10fa8c706e");
  });

  it("frame 38 + k is the float of groove pose k: the seated arm swept by offsets 1 to 3, minus the seated arm", () => {
    for (let k = 0; k < LIFTED; k++) {
      const { float } = expectedLifted(k);
      expect(new Set(shadowFrame(FLOAT + k).opaque()), `groove ${k}`).toEqual(float);
      expect(float.size, `groove ${k}`).toBeGreaterThan(30);
    }
  });

  it("a float frame is never a translated copy of its B2 frame: it holds every pixel of the B2 frame and adds only offset-3 pixels", () => {
    for (let k = 0; k < LIFTED; k++) {
      const [b2, float] = [new Set(shadowFrame(k).opaque()), new Set(shadowFrame(FLOAT + k).opaque())];
      const { seated } = expectedLifted(k);
      for (const point of b2) expect(float.has(point), `groove ${k}: ${point}`).toBe(true);
      const added = [...float].filter((point) => !b2.has(point));
      expect(added.length, `groove ${k}`).toBeGreaterThan(0);
      for (const point of added) {
        const [x, y] = parse(point);
        expect(seated.has(key(x - 3, y - 3)), `groove ${k}: ${point}`).toBe(true);
      }
    }
  });

  it("frame 71 + k is the needle-up ground shadow of groove pose k: the seated arm swept by offsets 0 to 2, minus the lifted arm", () => {
    for (let k = 0; k < LIFTED; k++) {
      const { up } = expectedLifted(k);
      expect(new Set(shadowFrame(UP + k).opaque()), `groove ${k}`).toEqual(up);
      expect(up.size, `groove ${k}`).toBeGreaterThan(30);
    }
  });

  it("the needle-up frame fills what the lifted arm vacates: every pixel only the seated arm covers holds shadow, and no pixel under the lifted arm does", () => {
    for (let k = 0; k < LIFTED; k++) {
      const { seated, lifted } = expectedLifted(k);
      const cast = new Set(shadowFrame(UP + k).opaque());
      let vacated = 0;
      for (const point of seated) {
        if (lifted.has(point)) continue;
        vacated++;
        expect(cast.has(point), `groove ${k}: vacated ${point}`).toBe(true);
      }
      expect(vacated, `groove ${k}`).toBeGreaterThan(5);
      for (const point of lifted) expect(cast.has(point), `groove ${k}: under the lifted arm ${point}`).toBe(false);
    }
  });

  // The anti-thickness guard: the 2 px look was rejected ("demasiado sombra, muy grueso"), so the ground shadow never reaches offset 3.
  it("the needle-up frame never extends beyond the seated silhouette's offset 2: every pixel is 0, 1 or 2 px down and right of a seated pixel", () => {
    for (let k = 0; k < LIFTED; k++) {
      const { seated } = expectedLifted(k);
      const cast = shadowFrame(UP + k).opaque();
      expect(cast.length, `groove ${k}`).toBeGreaterThan(30);
      for (const point of cast) {
        const [x, y] = parse(point);
        expect([0, 1, 2].some((o) => seated.has(key(x - o, y - o))), `groove ${k}: ${point}`).toBe(true);
      }
      // The farthest it reaches is as far as B2: no pixel lies in the third extra column or row.
      for (const point of cast) expect(parse(point)[0] < ARM_W + 2 && parse(point)[1] < ARM_H + 2, `groove ${k}: ${point}`).toBe(true);
    }
  });

  it("in every pose the shadow pixels at offsets 1 and 2 are contiguous with the arm silhouette (no 1 px gap)", () => {
    for (let index = 0; index < POSES; index++) {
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

  // The prototype's translated shadow left a 1 px gap between the arm and its shadow (R2-D6); A3 of `70-needle-arm.gif` left bare pixels where the headshell had been (R2-D12).
  it.each([
    ["the seated arm drawn over the float (R2-D6)", false, FLOAT, [1, 2, 3]],
    ["the lifted arm drawn over the needle-up shadow (R2-D12)", true, UP, [1, 2]],
  ] as const)("no background pixel lies between the arm and the shadow, with %s", (_name, liftedArm, first, offsets) => {
    for (let k = 0; k < LIFTED; k++) {
      const { seated, lifted } = expectedLifted(k);
      const body = liftedArm ? lifted : seated;
      const cast = new Set(shadowFrame(first + k).opaque());
      expect(body.size, `groove ${k}`).toBeGreaterThan(300);
      expect(cast.size, `groove ${k}`).toBeGreaterThan(30);
      // Every arm pixel's neighbours down and right, up to the farthest the shadow reaches, are arm or shadow.
      for (const point of body) {
        const [x, y] = parse(point);
        for (const offset of offsets) {
          expect(body.has(key(x + offset, y + offset)) || cast.has(key(x + offset, y + offset)), `groove ${k}: ${point} + ${offset}`).toBe(true);
        }
      }
      // The arm and its shadow are as connected as the arm alone.
      expect(groups(new Set([...body, ...cast])), `groove ${k}`).toBe(groups(body));
      // Each shadow pixel touches the arm or a shadow pixel that does.
      for (const point of cast) {
        const [x, y] = parse(point);
        expect(NEIGHBOURS_8.some(([dx, dy]) => body.has(key(x + dx, y + dy)) || cast.has(key(x + dx, y + dy))), `groove ${k}: ${point}`).toBe(true);
      }
    }
  });

  it("the shadow uses only the shade tone: never ink, mist or sage, and not a pixel on the arm it is drawn under", () => {
    for (let index = 0; index < COUNT; index++) {
      const frame = shadowFrame(index);
      expect(frame.of(SHADE).length, `frame ${index}`).toBe(frame.opaque().length);
      expect(frame.of(INK), `frame ${index}`).toEqual([]);
      if (index < POSES) {
        const { body } = expectedShadow(index);
        for (const point of frame.opaque()) expect(body.has(point), `pose ${index}: ${point}`).toBe(false);
      } else {
        const { seated, lifted } = expectedLifted((index - POSES) % LIFTED);
        const under = index < UP ? seated : lifted;
        for (const point of frame.opaque()) expect(under.has(point), `frame ${index}: ${point}`).toBe(false);
      }
    }
  });

  it("is solid, with no checker: some 2 x 2 block of shade in every frame", () => {
    for (let index = 0; index < COUNT; index++) {
      const set = new Set(shadowFrame(index).opaque());
      const block = [...set].some((point) => {
        const [x, y] = parse(point);
        return set.has(key(x + 1, y)) && set.has(key(x, y + 1)) && set.has(key(x + 1, y + 1));
      });
      expect(block, `frame ${index}`).toBe(true);
    }
  });

  it("holds the overhang in the extra rows and columns, and leaves the frame's top left corner clear", () => {
    const overhang = (from: number, to: number, beyond: number) =>
      Array.from({ length: to - from }, (_, i) => shadowFrame(from + i).opaque().some((point) => {
        const [x, y] = parse(point);
        return x >= beyond || y >= beyond + (ARM_H - ARM_W);
      }));
    expect(overhang(0, POSES, ARM_W).some(Boolean)).toBe(true);
    // Only the float frames reach the third extra column or row: the seated and needle-up frames' farthest offset is 2.
    for (let index = 0; index < COUNT; index++) expect(shadowFrame(index).at(0, 0)).toBe(CLEAR);
    const reachesThird = (index: number) => shadowFrame(index).opaque().some((point) => parse(point)[0] >= ARM_W + 2 || parse(point)[1] >= ARM_H + 2);
    for (let index = 0; index < POSES; index++) expect(reachesThird(index), `pose ${index}`).toBe(false);
    for (let k = 0; k < LIFTED; k++) expect(reachesThird(UP + k), `needle up ${k}`).toBe(false);
    expect(Array.from({ length: LIFTED }, (_, k) => reachesThird(FLOAT + k)).some(Boolean)).toBe(true);
  });

  it("is derived from the arm: a different arm gives a different shadow, in the poses and in the lifted frames", () => {
    const changed: Image = { ...armImage, data: new Uint8Array(armImage.data) };
    // Frame 0, pixel (0, 0): make it opaque ink, as a retouch could; its shadow lands at (1, 1) and (2, 2), and in the lifted frame also at (3, 3).
    changed.data.set([...palette[INK]!.rgb, 255], 0);
    const [before, after] = [shadowFrame(0), frameReader(armShadow.fromArm(changed, layout), W, 0)];
    expect([before.at(1, 1), before.at(2, 2)]).toEqual([CLEAR, CLEAR]);
    expect([after.at(1, 1), after.at(2, 2)]).toEqual([SHADE, SHADE]);
    const [floatBefore, floatAfter] = [shadowFrame(FLOAT), frameReader(armShadow.fromArm(changed, layout), W, FLOAT)];
    expect([floatBefore.at(1, 1), floatBefore.at(2, 2), floatBefore.at(3, 3)]).toEqual([CLEAR, CLEAR, CLEAR]);
    expect([floatAfter.at(1, 1), floatAfter.at(2, 2), floatAfter.at(3, 3)]).toEqual([SHADE, SHADE, SHADE]);
    // The needle-up frame: the pixel is not in the lifted frame 38, so it and its offsets 1 and 2 are shadow.
    const [upBefore, upAfter] = [shadowFrame(UP), frameReader(armShadow.fromArm(changed, layout), W, UP)];
    expect([upBefore.at(0, 0), upBefore.at(1, 1), upBefore.at(2, 2)]).toEqual([CLEAR, CLEAR, CLEAR]);
    expect([upAfter.at(0, 0), upAfter.at(1, 1), upAfter.at(2, 2), upAfter.at(3, 3)]).toEqual([SHADE, SHADE, SHADE, CLEAR]);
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
