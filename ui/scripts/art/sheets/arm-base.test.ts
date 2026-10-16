// @vitest-environment node
// The `arm-base` sheet (5.34h): where the arm meets the turntable. A dark disc
// with a shade ring, a light inner plate lit from the upper left, the silver
// L-shaped arm lock, the anti-skating dial on the rim, the lift platform under
// the arm and the arm rest where the tube lies at the rest pose.
import { describe, expect, it } from "vitest";

import { CLEAR, INK, MIST, SAGE, SHADE, getPixel } from "../draw.mjs";
import { armCells, armPoses } from "../tonearm.mjs";
import armBase from "./arm-base.mjs";
import { SHEETS } from "./index.mjs";
import { itIsASheet, layout } from "./testkit";

const layer = layout.layers.armBase;
const { armPivot } = layout.anchors;
/** The pivot pixel inside the frame. */
const C = { x: armPivot.x - layer.x, y: armPivot.y - layer.y };
const canvas = armBase.draw(layout);
const at = (x: number, y: number) => getPixel(canvas, x, y);
const distance = (x: number, y: number, from = C) => Math.hypot(x - from.x, y - from.y);
const light = (tone: number) => tone === MIST || tone === SAGE;

type Pixel = { x: number; y: number; tone: number };
const pixels: Pixel[] = [];
for (let y = 0; y < canvas.height; y++) for (let x = 0; x < canvas.width; x++) pixels.push({ x, y, tone: at(x, y) });
const mean = (list: Pixel[]) => list.reduce((sum, p) => sum + p.tone, 0) / list.length;
const NEAR = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;

describe("arm-base sheet", () => {
  itIsASheet(armBase, {
    count: 1,
    frame: { w: 42, h: 42 },
    anchor: { x: 21, y: 21 },
    hash: "3b82e0d67d950684cc64d410eed6ea1554ca54d53488cb648a1f317ae116d71f",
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
});

describe("the disc", () => {
  const opaque = pixels.filter((p) => p.tone !== CLEAR);

  it("is a dark disc of radius about 20 around the pivot, with an ink outline", () => {
    for (const { x, y } of opaque) expect(distance(x, y), `${x},${y}`).toBeLessThanOrEqual(20.5);
    for (const { x, y, tone } of pixels) if (distance(x, y) <= 19) expect(tone, `${x},${y}`).not.toBe(CLEAR);
    expect([at(C.x - 20, C.y), at(C.x, C.y - 20), at(C.x - 19, C.y - 5)]).toEqual([INK, INK, INK]);
    expect(at(C.x - 21, C.y)).toBe(CLEAR);
  });

  it("has a shade ring inside the outline and a dark (ink) field inside the ring", () => {
    const ring = pixels.filter((p) => p.x < C.x - 3 && distance(p.x, p.y) >= 18 && distance(p.x, p.y) <= 18.9);
    expect(ring.length).toBeGreaterThan(20);
    expect(ring.filter((p) => p.tone === SHADE).length / ring.length).toBeGreaterThan(0.7);
    const field = pixels.filter((p) => p.x < C.x && distance(p.x, p.y) >= 14.2 && distance(p.x, p.y) <= 16.5);
    expect(field.length).toBeGreaterThan(20);
    expect(field.filter((p) => p.tone === INK).length / field.length).toBeGreaterThan(0.9);
  });
});

describe("the inner plate", () => {
  it("is a light plate of radius about 12.5 centred on the pivot", () => {
    for (const [dx, dy] of [[-11, 0], [0, -11], [0, 7], [-8, -8], [-8, 8]] as const) {
      expect(light(at(C.x + dx, C.y + dy)), `${dx},${dy}`).toBe(true);
    }
    for (const [dx, dy] of [[-14, 0], [0, -14], [-10, -10]] as const) expect(light(at(C.x + dx, C.y + dy)), `${dx},${dy}`).toBe(false);
    // Centred: as far to the left as to the top.
    const row = pixels.filter((p) => p.y === C.y && p.x < C.x && light(p.tone));
    const col = pixels.filter((p) => p.x === C.x && p.y < C.y && light(p.tone));
    expect(C.x - Math.min(...row.map((p) => p.x))).toBe(C.y - Math.min(...col.map((p) => p.y)));
  });

  it("is lit from the upper left: the upper left of the plate is lighter than its lower right", () => {
    const plate = pixels.filter((p) => distance(p.x, p.y) <= 10);
    const upperLeft = plate.filter((p) => p.x - C.x + (p.y - C.y) < -3);
    const lowerRight = plate.filter((p) => p.x - C.x + (p.y - C.y) > 3);
    expect(upperLeft.length).toBeGreaterThan(30);
    expect(lowerRight.length).toBeGreaterThan(30);
    expect(mean(upperLeft) - mean(lowerRight)).toBeGreaterThan(0.6);
    expect(upperLeft.filter((p) => p.tone === MIST).length).toBeGreaterThan(12);
  });
});

/** The 4-connected components of the pixels of one tone inside a box (offsets from the pivot). */
function components(tone: number, box: { x0: number; x1: number; y0: number; y1: number }) {
  const inBox = (x: number, y: number) => x - C.x >= box.x0 && x - C.x <= box.x1 && y - C.y >= box.y0 && y - C.y <= box.y1;
  const seen = new Set<string>();
  const found: { x: number; y: number }[][] = [];
  for (const { x, y, tone: t } of pixels) {
    if (t !== tone || !inBox(x, y) || seen.has(`${x},${y}`)) continue;
    const part: { x: number; y: number }[] = [];
    const queue = [{ x, y }];
    seen.add(`${x},${y}`);
    while (queue.length > 0) {
      const p = queue.pop()!;
      part.push(p);
      for (const [dx, dy] of NEAR) {
        const [nx, ny] = [p.x + dx, p.y + dy];
        if (inBox(nx, ny) && at(nx, ny) === tone && !seen.has(`${nx},${ny}`)) {
          seen.add(`${nx},${ny}`);
          queue.push({ x: nx, y: ny });
        }
      }
    }
    found.push(part);
  }
  return found;
}

describe("the arm lock", () => {
  it("is a silver (mist) L-shaped wing on the upper right of the plate, outlined in ink", () => {
    // The mist of the plate reaches into this box too: the wing is the piece that is clear of the pivot.
    const wings = components(MIST, { x0: 4, x1: 16, y0: -16, y1: -3 }).filter(
      (part) => part.length >= 12 && part.every((p) => distance(p.x, p.y) > 8),
    );
    expect(wings).toHaveLength(1);
    const wing = wings[0]!;
    const [xs, ys] = [wing.map((p) => p.x), wing.map((p) => p.y)];
    const [w, h] = [Math.max(...xs) - Math.min(...xs) + 1, Math.max(...ys) - Math.min(...ys) + 1];
    expect(w).toBeGreaterThanOrEqual(5);
    expect(h).toBeGreaterThanOrEqual(6);
    // An L: it fills well under its bounding box.
    expect(wing.length / (w * h)).toBeLessThan(0.75);
    // Ink or its own shading all round it.
    for (const p of wing) {
      for (const [dx, dy] of NEAR) expect([INK, SAGE, MIST], `${p.x + dx},${p.y + dy}`).toContain(at(p.x + dx, p.y + dy));
    }
  });
});

describe("the anti-skating dial", () => {
  const centre = { x: C.x + 15, y: C.y + 1 };

  it("is a round knurled dial of radius 4 on the right of the rim, with an ink outline", () => {
    expect(distance(centre.x, centre.y)).toBeGreaterThan(14);
    expect(distance(centre.x, centre.y)).toBeLessThan(17);
    expect(at(centre.x + 4, centre.y)).toBe(INK);
    expect(at(centre.x - 4, centre.y)).toBe(INK);
    const dial = pixels.filter((p) => distance(p.x, p.y, centre) <= 3);
    expect(dial.filter((p) => p.tone === SAGE).length).toBeGreaterThanOrEqual(6);
    expect(dial.filter((p) => p.tone === MIST).length).toBeGreaterThanOrEqual(6);
    // Knurled: mist and sage alternate along rows on the lattice.
    const alternating = dial.filter((p) => [SAGE, MIST].includes(p.tone) && [SAGE, MIST].includes(at(p.x + 1, p.y)) && at(p.x + 1, p.y) !== p.tone);
    expect(alternating.length).toBeGreaterThanOrEqual(8);
  });

  it("stands out from the disc around it: its face is lighter than the dark field", () => {
    const face = pixels.filter((p) => distance(p.x, p.y, centre) <= 3 && p.tone !== INK);
    const around = pixels.filter((p) => distance(p.x, p.y, centre) > 5 && distance(p.x, p.y, centre) <= 7 && distance(p.x, p.y) < 18 && p.tone !== CLEAR);
    expect(mean(face)).toBeGreaterThan(mean(around) + 0.5);
  });
});

describe("the lift platform", () => {
  it("is a raised light platform under the arm, below the pivot and centred on it", () => {
    let found = false;
    for (let y = C.y + 8; y <= C.y + 13; y++) {
      const run = pixels.filter((p) => p.y === y && p.x >= C.x - 8 && p.x <= C.x + 8 && light(p.tone));
      if (run.length < 10) continue;
      const [left, right] = [Math.min(...run.map((p) => p.x)), Math.max(...run.map((p) => p.x))];
      if (at(left - 1, y) === INK && at(right + 1, y) === INK) {
        expect(Math.abs((left + right) / 2 - C.x)).toBeLessThanOrEqual(1);
        found = true;
      }
    }
    expect(found).toBe(true);
  });
});

describe("the arm rest", () => {
  const { rest } = armPoses(layout);
  const arm = armCells(rest).map((cell) => [C.x + cell.x, C.y + cell.y] as const);
  const armAt = new Set(arm.map(([x, y]) => `${x},${y}`));
  const post = { x0: 28, x1: 31, y0: 34, y1: 38 };

  it("is a small post on the chassis side of the tube where it lies at rest, touching its outline and clear of the arm", () => {
    for (let y = post.y0; y <= post.y1; y++) {
      const edge = Math.max(...arm.filter(([, ay]) => ay === y).map(([ax]) => ax));
      expect(post.x0 - edge, `row ${y}`).toBeGreaterThanOrEqual(1);
      expect(post.x0 - edge, `row ${y}`).toBeLessThanOrEqual(2);
      for (let x = post.x0; x <= post.x1; x++) expect(armAt.has(`${x},${y}`), `${x},${y}`).toBe(false);
    }
    const body = pixels.filter((p) => p.x >= post.x0 && p.x <= post.x1 && p.y >= post.y0 && p.y <= post.y1);
    expect(body.filter((p) => p.tone === INK).length).toBeGreaterThanOrEqual(14); // outline
    expect(body.filter((p) => p.tone === MIST).length).toBeGreaterThanOrEqual(2); // lit top
    expect(body.filter((p) => p.tone === SAGE || p.tone === SHADE).length).toBeGreaterThanOrEqual(4);
  });

  it("is not on the record side of the tube", () => {
    const leftOfTube = pixels.filter((p) => p.x >= 12 && p.x <= 18 && p.y >= post.y0 && p.y <= post.y1 && light(p.tone));
    expect(leftOfTube).toHaveLength(0);
  });
});
