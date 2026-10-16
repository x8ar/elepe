// @vitest-environment node
import { describe, expect, it } from "vitest";

import { halftoneFrames } from "../halftone.mjs";
import { pixelHash } from "../png.mjs";
import { rotateFrames } from "../rotsprite.mjs";
import { ANCHOR_PIXEL, MASTER, armGeometry, armUpAngles, readMaster } from "../tonearm.mjs";
import armDown from "./arm-down.mjs";
import armUp from "./arm-up.mjs";
import { armFrame } from "./rotsprite-arm.mjs";
import { itIsASheet, layout, palette } from "./testkit";

type Image = { width: number; height: number; data: Uint8Array };

const { w: W, h: H, anchor, offset } = armFrame(layout);
const [down, up] = [armDown.generate(layout, palette) as Image, armUp.generate(layout, palette) as Image];

/** One frame of a strip, as an image. */
function frameOf(strip: Image, index: number): Image {
  const data = new Uint8Array(W * H * 4);
  for (let y = 0; y < H; y++) {
    data.set(strip.data.subarray((y * strip.width + index * W) * 4, (y * strip.width + (index + 1) * W) * 4), y * W * 4);
  }
  return { width: W, height: H, data };
}

const opaqueAt = (image: Image, x: number, y: number) => image.data[(y * image.width + x) * 4 + 3] === 255;

/** The master placed in a clear frame at the frame's offset. */
function placedMaster(): Image {
  const master = readMaster("arm-master") as Image;
  const data = new Uint8Array(W * H * 4);
  for (let y = 0; y < master.height; y++) {
    for (let x = 0; x < master.width; x++) {
      const from = (y * master.width + x) * 4;
      data.set(master.data.subarray(from, from + 4), ((y + offset.y) * W + x + offset.x) * 4);
    }
  }
  return { width: W, height: H, data };
}

describe("the arm frame", () => {
  it("is one size for every pose, with the pivot at the master's pivot pixel", () => {
    // 105 x 127: the master turned by every angle spans x from -64 to +37 and y from 0 to 125, plus a pixel all round and one more on the left for the lattice.
    expect(armFrame(layout)).toEqual({ w: 105, h: 127, offset: { x: 67, y: 1 }, anchor: { x: 83, y: 24 } });
    expect(anchor).toEqual({ x: ANCHOR_PIXEL.x + offset.x, y: ANCHOR_PIXEL.y + offset.y });
    expect(armDown.frame(layout)).toEqual({ w: W, h: H });
    expect(armUp.frame(layout)).toEqual({ w: W, h: H });
    expect(armDown.anchor(layout)).toEqual(anchor);
    expect(armUp.anchor(layout)).toEqual(anchor);
  });

  it("is worked out once per layout: asking again gives the same frame, not another pass over the master", () => {
    expect(armFrame(layout)).toBe(armFrame(layout));
    expect(armFrame(structuredClone(layout))).toBe(armFrame(layout));
  });

  it("keeps the (x + y) lattice of the world: the pivot pixel has the parity of the armPivot anchor", () => {
    const { armPivot } = layout.anchors;
    expect((anchor.x + anchor.y) % 2).toBe((armPivot.x + armPivot.y) % 2);
  });

  it("holds every pose with a clear border: nothing is cut off", () => {
    for (let i = 0; i < 14; i++) {
      const frame = frameOf(up, i);
      for (let x = 0; x < W; x++) expect([i, x, opaqueAt(frame, x, 0), opaqueAt(frame, x, H - 1)]).toEqual([i, x, false, false]);
      for (let y = 0; y < H; y++) expect([i, y, opaqueAt(frame, 0, y), opaqueAt(frame, W - 1, y)]).toEqual([i, y, false, false]);
    }
  });

  it("is tight: poses come within 4 px of each side", () => {
    const near = (side: (x: number, y: number) => number) => {
      let best = Infinity;
      for (let i = 0; i < 14; i++) {
        const frame = frameOf(up, i);
        for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (opaqueAt(frame, x, y)) best = Math.min(best, side(x, y));
      }
      return best;
    };
    expect(near((x) => x)).toBeLessThanOrEqual(4);
    expect(near((x) => W - 1 - x)).toBeLessThanOrEqual(4);
    expect(near((_x, y) => y)).toBeLessThanOrEqual(4);
    expect(near((_x, y) => H - 1 - y)).toBeLessThanOrEqual(4);
  });
});

describe("arm-down", () => {
  itIsASheet(armDown, {
    count: 13,
    frame: { w: 105, h: 127 },
    anchor: { x: 83, y: 24 },
    hash: "f77f95e589ef27599aad381b7e1e26e34b413ec739ddf7a990643503a6b098e3",
  });
});

describe("arm-up", () => {
  itIsASheet(armUp, {
    count: 14,
    frame: { w: 105, h: 127 },
    anchor: { x: 83, y: 24 },
    hash: "868f8925a428e38fd024ab50fa9d849e29348aad5cd2605ce875be4f152abc63",
  });

  it("repeats the 13 poses of arm-down and adds the rest", () => {
    for (let i = 0; i < 13; i++) {
      expect([i, pixelHash(frameOf(up, i))]).toEqual([i, pixelHash(frameOf(down, i))]);
    }
    expect(pixelHash(frameOf(up, 13))).not.toBe(pixelHash(frameOf(up, 12)));
  });

  it("draws the rest as the master itself: the half-tone pass leaves a hand-drawn checker as it is", () => {
    expect(pixelHash(frameOf(up, 13))).toBe(pixelHash(placedMaster()));
  });
});

describe("the poses", () => {
  it("are all different", () => {
    const hashes = Array.from({ length: 14 }, (_, i) => pixelHash(frameOf(up, i)));
    expect(new Set(hashes)).toHaveProperty("size", 14);
  });

  it("keep the pivot where it is: the pivot pixel is opaque in every frame", () => {
    for (let i = 0; i < 14; i++) expect([i, opaqueAt(frameOf(up, i), anchor.x, anchor.y)]).toEqual([i, true]);
  });

  it("put the stylus where the angle maths says: the headshell is under that point in every frame", () => {
    const { pivot, stylus } = armGeometry(layout);
    const angles = armUpAngles(layout);
    angles.forEach((degrees: number, i: number) => {
      const [sin, cos] = [Math.sin((degrees * Math.PI) / 180), Math.cos((degrees * Math.PI) / 180)];
      const [dx, dy] = [stylus.x - pivot.x, stylus.y - pivot.y];
      // Frame pixel under the stylus: the pivot pixel plus the turned offset (the pivot is half a pixel left of it).
      const [x, y] = [
        Math.round(anchor.x - 0.5 + cos * dx - sin * dy),
        Math.round(anchor.y + sin * dx + cos * dy),
      ];
      expect([i, opaqueAt(frameOf(up, i), x, y)]).toEqual([i, true]);
    });
  });

  it("are the master turned about its pivot, then half-toned: the same as running the two steps by hand", () => {
    const pivot = { x: MASTER.pivot.x + 0.5 + offset.x, y: MASTER.pivot.y + 0.5 + offset.y };
    const angles = armUpAngles(layout);
    const byHand = halftoneFrames(rotateFrames(placedMaster(), palette, angles, pivot), palette, W);
    expect(pixelHash(up)).toBe(pixelHash(byHand));
  });
});
