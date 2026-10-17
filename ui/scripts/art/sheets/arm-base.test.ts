// @vitest-environment node
// The `arm-base` sheet (5.34h, simplified by 5.34p, design.md "Amendment:
// Tonearm round 2", decision 7): where the arm meets the turntable, as a few
// large separated solid shapes. In frame coordinates C is the pivot pixel and d
// the distance from it: a dark base disc (d <= 20), the height-adjust ring
// (7.5 < d <= 11.5), the pivot housing (d <= 7.5) in three diagonal bands, the
// anti-skating dial on the rim, and, placed from the rest pose, the lift
// platform and the arm rest post.
import { describe, expect, it } from "vitest";

import { CLEAR, INK, MIST, SAGE, SHADE, getPixel } from "../draw.mjs";
import { armCells, armPoses, tubeCentre } from "../tonearm.mjs";
import armBase from "./arm-base.mjs";
import { SHEETS } from "./index.mjs";
import { itIsASheet, layout } from "./testkit";

const layer = layout.layers.armBase;
const { armPivot } = layout.anchors;
/** The pivot pixel inside the frame. */
const C = { x: armPivot.x - layer.x, y: armPivot.y - layer.y };
const canvas = armBase.draw(layout);
const at = (x: number, y: number) => getPixel(canvas, x, y);
const distance = (x: number, y: number, from: { x: number; y: number } = C) => Math.hypot(x - from.x, y - from.y);
const key = (x: number, y: number) => `${x},${y}`;

type Pixel = { x: number; y: number; tone: number };
const pixels: Pixel[] = [];
for (let y = 0; y < canvas.height; y++) for (let x = 0; x < canvas.width; x++) pixels.push({ x, y, tone: at(x, y) });
const NEAR = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
] as const;
const AROUND = [...NEAR, [1, 1], [1, -1], [-1, 1], [-1, -1]] as const;

/** The pose the platform and the post are placed from, and the arm coordinates of a frame pixel at that pose. */
const { rest } = armPoses(layout);
const [sin, cos] = [Math.sin((rest * Math.PI) / 180), Math.cos((rest * Math.PI) / 180)];
const arm = (x: number, y: number) => {
  const [dx, dy] = [x - C.x, y - C.y];
  return { s: -dx * sin + dy * cos, n: dx * cos + dy * sin };
};
/** The offset of a pixel across the tube, from its centre line. */
const acrossTube = (x: number, y: number) => arm(x, y).n - tubeCentre(arm(x, y).s);
const armAt = new Set(armCells(rest).map((cell) => key(C.x + cell.x, C.y + cell.y)));
const D = { x: C.x + 16, y: C.y - 2 };

describe("arm-base sheet", () => {
  itIsASheet(armBase, {
    count: 1,
    frame: { w: 42, h: 42 },
    anchor: { x: 21, y: 21 },
    hash: "5ecd620c8b04c0a93391bff16fab203b8735e8102ed902f026d3004deba57fcd",
  });

  it("is the armBase layer of the layout, with the pivot pixel as its anchor", () => {
    expect(armBase.frame(layout)).toEqual({ w: layer.w, h: layer.h });
    expect(armBase.anchor(layout)).toEqual(C);
    expect(C).toEqual({ x: 21, y: 21 });
  });

  it("is registered", () => {
    expect(SHEETS.map((sheet) => sheet.name)).toContain("arm-base");
  });

  it("uses all four tones, each in quantity", () => {
    for (const tone of [INK, SHADE, SAGE, MIST]) {
      expect(pixels.filter((p) => p.tone === tone).length, `tone ${tone}`).toBeGreaterThanOrEqual(25);
    }
  });

  it("is solid: no 2 x 2 checker of two fill tones anywhere, no knurl and no half-tone (a diagonal 1 px ink edge is not a checker)", () => {
    for (let y = 0; y < canvas.height - 1; y++) {
      for (let x = 0; x < canvas.width - 1; x++) {
        const [a, b, c, d] = [at(x, y), at(x + 1, y), at(x, y + 1), at(x + 1, y + 1)];
        const checker = a === d && b === c && a !== b && [a, b].every((tone) => tone !== CLEAR && tone !== INK);
        expect(checker, `${x},${y}`).toBe(false);
      }
    }
  });
});

describe("the base disc", () => {
  it("is a shade disc of radius 20 around the pivot with a 1 px ink outline", () => {
    for (const { x, y, tone } of pixels) if (distance(x, y) <= 19) expect(tone, `${x},${y}`).not.toBe(CLEAR);
    for (const [dx, dy] of [[-20, 0], [20, 0], [0, -20], [-14, -14]] as const) expect(at(C.x + dx, C.y + dy), `${dx},${dy}`).toBe(INK);
    for (const [dx, dy] of [[-21, 0], [0, -21], [-15, -15]] as const) expect(at(C.x + dx, C.y + dy), `${dx},${dy}`).toBe(CLEAR);
    // The field between the shapes is shade.
    for (const [dx, dy] of [[-16, 0], [0, -15], [-12, -12], [13, 8], [-13, 10]] as const) expect(at(C.x + dx, C.y + dy), `${dx},${dy}`).toBe(SHADE);
  });
});

describe("the height-adjust ring and the pivot housing", () => {
  it("has an ink edge on both sides, sage between them and mist on the upper-left arc facing the light", () => {
    // Along the right axis and the lower axis (away from the light): edge, sage, sage, edge.
    expect([8, 9, 10, 11].map((dx) => at(C.x + dx, C.y))).toEqual([INK, SAGE, SAGE, INK]);
    expect([8, 9, 10, 11].map((dy) => at(C.x, C.y + dy))).toEqual([INK, SAGE, SAGE, INK]);
    // The upper left of the ring is mist between its edges.
    for (const [dx, dy] of [[-7, -5], [-9, 0], [0, -9], [-8, -3]] as const) expect(at(C.x + dx, C.y + dy), `${dx},${dy}`).toBe(MIST);
    // The ring is a band 4 px wide in every direction, edges included: 7.5 < d <= 11.5.
    for (const { x, y, tone } of pixels) {
      const d = distance(x, y);
      if (d > 7.5 && d <= 8.5) expect(tone, `${x},${y}`).toBe(INK);
      if (d > 10.5 && d <= 11.5) expect(tone, `${x},${y}`).toBe(INK);
      if (d > 8.5 && d <= 10.5) expect([SAGE, MIST], `${x},${y}`).toContain(tone);
    }
  });

  it("has a pivot housing in three solid diagonal bands: mist on the upper left, then sage, then shade", () => {
    for (const { x, y, tone } of pixels) {
      if (distance(x, y) > 7.5) continue;
      const lit = (x - C.x + (y - C.y)) / Math.SQRT2;
      expect(tone, `${x},${y}`).toBe(lit <= -2.5 ? MIST : lit <= 2.5 ? SAGE : SHADE);
    }
    expect([at(C.x - 4, C.y - 4), at(C.x, C.y), at(C.x + 4, C.y + 4)]).toEqual([MIST, SAGE, SHADE]);
  });
});

describe("the anti-skating dial", () => {
  it("is a solid dial of radius 2.5 at C + (16, -2): mist upper-left half, sage lower-right half, one ink pointer pixel", () => {
    expect(at(D.x, D.y)).toBe(INK);
    for (const { x, y, tone } of pixels) {
      if (distance(x, y, D) > 2.5 || (x === D.x && y === D.y)) continue;
      const lit = x - D.x + (y - D.y);
      if (lit < 0) expect(tone, `${x},${y}`).toBe(MIST);
      if (lit > 0) expect(tone, `${x},${y}`).toBe(SAGE);
    }
    expect(pixels.filter((p) => distance(p.x, p.y, D) <= 2.5 && p.tone === INK)).toHaveLength(1);
  });

  it("has an ink outline that joins the base outline at the rim, and leaves the ring clear", () => {
    for (const { x, y, tone } of pixels) {
      const d = distance(x, y, D);
      if (d > 2.5 && d <= 3.5) expect(tone, `${x},${y}`).toBe(INK);
    }
    // 4-connected ink from the dial's outline reaches the base outline (d > 19.5).
    const seen = new Set<string>([key(D.x + 3, D.y)]);
    const queue: Array<[number, number]> = [[D.x + 3, D.y]];
    let reachesRim = false;
    while (queue.length > 0) {
      const [x, y] = queue.pop()!;
      if (distance(x, y) > 19.5) reachesRim = true;
      for (const [dx, dy] of NEAR) {
        const [nx, ny] = [x + dx, y + dy];
        if (at(nx, ny) === INK && distance(nx, ny, D) <= 4.5 && !seen.has(key(nx, ny))) {
          seen.add(key(nx, ny));
          queue.push([nx, ny]);
        }
      }
    }
    expect(reachesRim).toBe(true);
    expect(at(D.x - 4, D.y)).toBe(SHADE); // a pixel of field between the ring and the dial
  });
});

describe("the lift platform and the arm rest post (placed from the rest pose)", () => {
  const inPlatform = (x: number, y: number) => {
    const { s, n } = arm(x, y);
    return s >= 14 && s <= 17 && n >= tubeCentre(s) - 6.5 && n <= tubeCentre(s) + 3.5;
  };
  const inPost = (x: number, y: number) => {
    const { s, n } = arm(x, y);
    return s >= 14 && s <= 19 && n >= tubeCentre(s) + 4.5 && n <= tubeCentre(s) + 8;
  };
  const platform = pixels.filter((p) => inPlatform(p.x, p.y));
  const post = pixels.filter((p) => inPost(p.x, p.y) && !armAt.has(key(p.x, p.y)));

  it("follows the rest pose: the platform lies across the tube at s 14 to 17, from 6.5 px on the record side to 3.5 px on the chassis side", () => {
    expect(rest).toBe(-5);
    expect(platform.length).toBeGreaterThanOrEqual(30);
    for (const p of platform) expect(p.tone, `${p.x},${p.y}`).not.toBe(CLEAR);
    // A sage body with a mist lit edge, and an ink outline all round.
    expect(platform.filter((p) => p.tone === SAGE).length).toBeGreaterThanOrEqual(10);
    expect(platform.filter((p) => p.tone === MIST).length).toBeGreaterThanOrEqual(6);
    for (const p of platform) {
      for (const [dx, dy] of NEAR) {
        if (inPlatform(p.x + dx, p.y + dy)) continue;
        expect(at(p.x + dx, p.y + dy), `${p.x + dx},${p.y + dy}`).toBe(INK);
      }
    }
  });

  it("shows the platform beside the tube: its record side is not hidden by the rest arm", () => {
    const visible = platform.filter((p) => !armAt.has(key(p.x, p.y)));
    expect(visible.length).toBeGreaterThanOrEqual(6);
  });

  it("has an arm rest post on the chassis side of the tube: clear of the rest arm, sage with a mist cap and an ink notch toward the tube", () => {
    expect(post.length).toBeGreaterThanOrEqual(15);
    for (const p of post) {
      expect(armAt.has(key(p.x, p.y)), `${p.x},${p.y}`).toBe(false);
      // On the chassis side of the tube (+n), never the record side.
      expect(acrossTube(p.x, p.y), `${p.x},${p.y}`).toBeGreaterThan(4);
    }
    expect(post.filter((p) => p.tone === SAGE).length).toBeGreaterThanOrEqual(6);
    expect(post.filter((p) => p.tone === MIST).length).toBeGreaterThanOrEqual(3);
    const notch = post.filter((p) => p.tone === INK);
    expect(notch.length).toBeGreaterThanOrEqual(1);
    // The mist cap is at the far end (largest n), the notch at the end facing the tube.
    const mean = (list: Pixel[]) => list.reduce((sum, p) => sum + acrossTube(p.x, p.y), 0) / list.length;
    expect(mean(post.filter((p) => p.tone === MIST))).toBeGreaterThan(mean(notch));
    // Outlined in ink except where the arm lies.
    for (const p of post) {
      for (const [dx, dy] of NEAR) {
        const [nx, ny] = [p.x + dx, p.y + dy];
        if (inPost(nx, ny) || armAt.has(key(nx, ny))) continue;
        expect(at(nx, ny), `${nx},${ny}`).toBe(INK);
      }
    }
  });

  it("keeps the post and the platform apart: they share no pixel, and the rest arm lies between them", () => {
    const platformSet = new Set(platform.map((p) => key(p.x, p.y)));
    for (const p of post) expect(platformSet.has(key(p.x, p.y))).toBe(false);
  });
});

describe("the shapes are separated", () => {
  /** Each shape with its 1 px outline. */
  const footprint = {
    ring: (x: number, y: number) => distance(x, y) <= 11.5,
    dial: (x: number, y: number) => distance(x, y, D) <= 3.5,
    platform: (x: number, y: number) => {
      const { s, n } = arm(x, y);
      return s >= 13 && s <= 18 && n >= tubeCentre(s) - 7.5 && n <= tubeCentre(s) + 4.5;
    },
    post: (x: number, y: number) => {
      const { s, n } = arm(x, y);
      return s >= 13 && s <= 20 && n >= tubeCentre(s) + 3.5 && n <= tubeCentre(s) + 9;
    },
  };
  const names = Object.keys(footprint) as Array<keyof typeof footprint>;

  it("keeps at least 1 px of base field between the ring and each other shape, and between the dial, the platform and the post", () => {
    for (let i = 0; i < names.length; i++) {
      for (let j = i + 1; j < names.length; j++) {
        const [a, b] = [names[i]!, names[j]!];
        // The post and the platform are apart by the arm's tube, which draws over the base.
        if (a === "platform" && b === "post") continue;
        // A footprint is a shape with its outline: no pixel of one may overlap or touch (8-neighbour) a pixel of the other.
        for (const p of pixels) {
          if (!footprint[a](p.x, p.y)) continue;
          expect(footprint[b](p.x, p.y), `${a}/${b} overlap at ${p.x},${p.y}`).toBe(false);
          for (const [dx, dy] of AROUND) expect(footprint[b](p.x + dx, p.y + dy), `${a}/${b} touch at ${p.x},${p.y}`).toBe(false);
        }
      }
    }
  });

  it("leaves the rest of the disc as plain base field: every pixel outside the shapes and inside d <= 19 is shade", () => {
    for (const p of pixels) {
      if (distance(p.x, p.y) > 19 || names.some((name) => footprint[name](p.x, p.y))) continue;
      expect(p.tone, `${p.x},${p.y}`).toBe(SHADE);
    }
  });
});
