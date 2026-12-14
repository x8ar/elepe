// @vitest-environment node
// The tonearm drawn from geometry (design.md, "Amendment: Tonearm from
// geometry"): the parts and their shading (5.34a), the per-pose renderer
// (5.34b) and the poses and frame (5.34c).
import { describe, expect, it } from "vitest";

import { CLEAR, INK, MIST, SAGE, SHADE, getPixel, toImage } from "./draw.mjs";
import { halftoneCanvas } from "./halftone.mjs";
import { readLayout } from "./layout.mjs";
import { loadPalette } from "./palette.mjs";
import { pixelHash } from "./png.mjs";
import {
  COLLAR,
  HEADSHELL,
  LIGHT,
  RUNOUT_CLEARANCE,
  STYLUS,
  YOKE_ANGLE,
  armCanvas,
  armCells,
  armPoses,
  cylinderTone,
  poseFrame,
  renderArm,
  sample,
  stylusAngle,
  tubeCentre,
} from "./tonearm.mjs";

const RAD = Math.PI / 180;
const palette = loadPalette();
const TOLERANCE = 1e-9;

/** A point given in headshell coordinates (along its axis, across it), in arm coordinates. */
function atHeadshell(along: number, across: number) {
  const { phi, s0, n0 } = HEADSHELL;
  return sample(s0 + along * Math.cos(phi) + across * Math.sin(phi), n0 - along * Math.sin(phi) + across * Math.cos(phi));
}

describe("the light", () => {
  it("is a unit vector from the upper left, above the screen", () => {
    expect(Math.hypot(...LIGHT)).toBeCloseTo(1, 12);
    expect(LIGHT[0]).toBeLessThan(0);
    expect(LIGHT[1]).toBeLessThan(0);
    expect(LIGHT[2]).toBeGreaterThan(0);
    expect(LIGHT[0] / LIGHT[2]).toBeCloseTo(-0.55 / 0.58, 12);
    expect(LIGHT[1] / LIGHT[2]).toBeCloseTo(-0.6 / 0.58, 12);
  });
});

describe("cylinderTone", () => {
  const right = [1, 0]; // the across direction of an arm that points straight down
  const down = [0, 1]; // the across direction of an arm that points left
  const left = [-1, 0]; // the across direction of an arm that points up

  it.each([
    [-1, SAGE],
    [-0.5, MIST],
    [0, SAGE],
    [0.5, SHADE],
    [1, SHADE],
  ])("at offset %f across an arm that points down it is tone %i (mist above 0.66, sage above 0.30, else shade)", (t, tone) => {
    expect(cylinderTone(t, right)).toBe(tone);
  });

  it("keeps the light on the screen: the same offset turns light or dark with the direction across the arm", () => {
    expect(cylinderTone(-0.5, down)).toBe(MIST);
    expect(cylinderTone(0.5, down)).toBe(SHADE);
    // Across an arm that points up, the lit side is the positive offset.
    expect(cylinderTone(-0.5, left)).toBe(SHADE);
    expect(cylinderTone(0.5, left)).toBe(MIST);
  });

  it("follows L . N across the whole width: mist above 0.66, sage above 0.30, else shade", () => {
    const seen = new Set<number>();
    for (let i = -1000; i <= 1000; i++) {
      const t = i / 1000;
      // N = (t, 0, sqrt(1 - t^2)) for an across direction (1, 0).
      const lit = LIGHT[0] * t + LIGHT[2] * Math.sqrt(1 - t * t);
      const tone = cylinderTone(t, right);
      seen.add(tone);
      expect(tone).toBe(lit > 0.66 ? MIST : lit > 0.3 ? SAGE : SHADE);
    }
    expect([...seen].sort()).toEqual([SHADE, SAGE, MIST].sort());
  });
});

describe("the counterweight, stem and pivot", () => {
  it("is a cylinder of half-width 7.5 from s -21 to -8 with a darker rear band and front ring", () => {
    expect(sample(-15, 0)).toMatchObject({ part: "counterweight", kind: "cylinder", t: 0, darker: false });
    expect(sample(-15, 7.4)).toMatchObject({ part: "counterweight", t: 7.4 / 7.5 });
    expect(sample(-15, 7.6)).toBeNull();
    expect(sample(-21.1, 0)).toBeNull();
    expect(sample(-20.9, 0)).toMatchObject({ part: "counterweight", darker: true });
    expect(sample(-18.1, 0)).toMatchObject({ part: "counterweight", darker: true });
    expect(sample(-17.9, 0)).toMatchObject({ part: "counterweight", darker: false });
    expect(sample(-10.6, 0)).toMatchObject({ part: "counterweight", darker: false });
    expect(sample(-10.4, 0)).toMatchObject({ part: "counterweight", darker: true });
  });

  it("joins the pivot with a stem of half-width 2.2 from s -8 to -3", () => {
    expect(sample(-7.9, 0)).toMatchObject({ part: "stem", kind: "cylinder", t: 0 });
    expect(sample(-5, 2.1)).toMatchObject({ part: "stem", t: 2.1 / 2.2 });
    expect(sample(-5, 2.3)).toBeNull();
    expect(sample(-8.1, 0)).toMatchObject({ part: "counterweight" });
  });

  it("has a mist pivot cap of radius 3.6 with an ink screw under radius 1.3", () => {
    // The cap lies over the yoke bar, so the screw shows at the pivot.
    expect(sample(0, 0)).toMatchObject({ part: "cap-screw", kind: "flat", tone: INK });
    expect(sample(1.2, 0)).toMatchObject({ part: "cap-screw", tone: INK });
    expect(sample(1.4, 0)).toMatchObject({ part: "pivot-cap", kind: "flat", tone: MIST });
    expect(sample(0, 3.5)).toMatchObject({ part: "pivot-cap" });
    expect(sample(0, 3.7)).toBeNull();
  });
});

describe("the yoke bar", () => {
  const [sin, cos] = [Math.sin(YOKE_ANGLE), Math.cos(YOKE_ANGLE)];

  it("turns with the arm at -38 degrees to it, 7 long each way and half-width 1.9, shaded as a cylinder", () => {
    expect(YOKE_ANGLE).toBeCloseTo(-38 * RAD, 12);
    // The bar lies along the direction (sin, cos) of the (s, n) plane.
    expect(sample(6 * sin, 6 * cos)).toMatchObject({ part: "yoke", kind: "cylinder", t: expect.closeTo(0, 9) });
    expect(sample(6.9 * sin, 6.9 * cos)).toMatchObject({ part: "yoke" });
    expect(sample(7.2 * sin, 7.2 * cos)).toBeNull();
    expect(sample(-6.9 * sin, -6.9 * cos)).toMatchObject({ part: "yoke" });
    // Across the bar the offset runs from -1 to 1 over its width.
    const across = [cos, -sin]; // unit (s, n) vector across the bar
    const point: [number, number] = [6 * sin + 1.7 * across[0]!, 6 * cos + 1.7 * across[1]!];
    expect(sample(...point)).toMatchObject({ part: "yoke", t: expect.closeTo(1.7 / 1.9, 9) });
    expect(sample(6 * sin + 2.0 * across[0]!, 6 * cos + 2.0 * across[1]!)).toBeNull();
  });
});

describe("the tube", () => {
  it("follows a centre line that is nearly straight, drifts right, then bends once toward the record (a J)", () => {
    expect(tubeCentre(6)).toBeCloseTo(0, 12);
    expect(tubeCentre(30)).toBeCloseTo(1.2, 12);
    expect(tubeCentre(52)).toBeCloseTo(2.3, 12);
    expect(tubeCentre(51.9)).toBeCloseTo(0.05 * 45.9, 12);
    expect(tubeCentre(64)).toBeCloseTo(2.3 - 0.034 * 144, 12);
    expect(tubeCentre(75)).toBeCloseTo(2.3 - 0.034 * 529, 12);
    // Nearly straight for the first 46 px: never more than 2.3 off the axis.
    for (let s = 6; s <= 52; s += 1) expect(Math.abs(tubeCentre(s))).toBeLessThanOrEqual(2.3 + TOLERANCE);
    // Then one bend, always the same way: the centre line keeps moving toward the record.
    for (let s = 53; s <= 75; s += 1) expect(tubeCentre(s)).toBeLessThan(tubeCentre(s - 1));
  });

  it("has radius 2.6 from s = 4 to the collar, shaded as a cylinder", () => {
    expect(sample(30, tubeCentre(30))).toMatchObject({ part: "tube", kind: "cylinder", t: 0 });
    expect(sample(30, tubeCentre(30) + 2.5)).toMatchObject({ part: "tube", t: expect.closeTo(2.5 / 2.6, 9) });
    expect(sample(30, tubeCentre(30) - 2.5)).toMatchObject({ part: "tube", t: expect.closeTo(-2.5 / 2.6, 9) });
    expect(sample(30, tubeCentre(30) + 2.7)).toBeNull();
    expect(sample(4.1, tubeCentre(4.1))).toMatchObject({ part: "tube" });
  });

  it("has a knurled collar of radius 3.4 from s 70 to 75", () => {
    expect(COLLAR).toEqual([70, 75]);
    expect(sample(69.9, tubeCentre(69.9))).toMatchObject({ part: "tube" });
    expect(sample(70.1, tubeCentre(70.1))).toMatchObject({ part: "collar", kind: "cylinder", knurled: true });
    expect(sample(72, tubeCentre(72) + 3.3)).toMatchObject({ part: "collar", t: expect.closeTo(3.3 / 3.4, 9) });
    expect(sample(72, tubeCentre(72) + 3.5)).toBeNull();
  });
});

describe("the headshell", () => {
  it("is 24 degrees toward the record from the end of the collar, 24 long and 8.4 wide", () => {
    expect(HEADSHELL.phi).toBeCloseTo(24 * RAD, 12);
    expect([HEADSHELL.halfLength, HEADSHELL.halfWidth]).toEqual([12, 4.2]);
    // Its back end meets the collar's end on the tube's centre line.
    expect(atHeadshell(-11.9, 0)).toMatchObject({ part: "head" });
    const back = [HEADSHELL.s0 - 12 * Math.cos(HEADSHELL.phi), HEADSHELL.n0 + 12 * Math.sin(HEADSHELL.phi)];
    expect(back[0]).toBeCloseTo(COLLAR[1], 9);
    expect(back[1]).toBeCloseTo(tubeCentre(COLLAR[1]), 9);
  });

  it("is a flat shade plate with a lit edge, bounded by its half-length and half-width", () => {
    expect(atHeadshell(1.2, 0)).toMatchObject({ part: "head", kind: "flat", tone: SHADE, lit: true });
    expect(atHeadshell(11.9, 0)).toMatchObject({ part: "head" });
    expect(atHeadshell(12.1, 0)).toBeNull();
    expect(atHeadshell(1.2, 4.1)).toMatchObject({ part: "head" });
    expect(atHeadshell(1.2, 4.3)).toBeNull();
  });

  it("has three through-holes of radius 1.55 in a row along its axis, drawn ink", () => {
    for (const along of [-6.5, -1.5, 3.5]) {
      expect(atHeadshell(along, 0)).toMatchObject({ part: "hole", kind: "flat", tone: INK });
      expect(atHeadshell(along + 1.5, 0)).toMatchObject({ part: "hole" });
      expect(atHeadshell(along, 1.5)).toMatchObject({ part: "hole" });
      expect(atHeadshell(along, 1.6)).toMatchObject({ part: "head" });
    }
    expect(atHeadshell(-4, 0)).toMatchObject({ part: "head" });
  });

  it("has two sage screws at the front, either side of the axis", () => {
    for (const across of [-1.9, 1.9]) {
      expect(atHeadshell(10, across)).toMatchObject({ part: "screw", kind: "flat", tone: SAGE });
    }
    expect(atHeadshell(10, 0)).toMatchObject({ part: "head" });
    expect(atHeadshell(10, 3.2)).toMatchObject({ part: "head" });
    expect(atHeadshell(8, 1.9)).toMatchObject({ part: "head" });
  });

  it("carries a finger-lift wire on the record side, outside the plate", () => {
    const wire = atHeadshell(7, -(HEADSHELL.halfWidth + (7 - 3) * 0.65));
    expect(wire).toMatchObject({ part: "lift", kind: "flat", tone: SHADE });
    expect(wire).not.toHaveProperty("lit", true);
    expect(atHeadshell(7, HEADSHELL.halfWidth + 2.6)).toBeNull(); // not on the other side
    expect(atHeadshell(2, -(HEADSHELL.halfWidth + 1))).toBeNull(); // starts at 3 along the plate
  });
});

describe("the stylus", () => {
  it("is on the headshell axis, 0.75 of the half-length from its centre toward the front", () => {
    const { phi, s0, n0, halfLength } = HEADSHELL;
    const reach = 0.75 * halfLength;
    expect(STYLUS.s).toBeCloseTo(s0 + reach * Math.cos(phi), 12);
    expect(STYLUS.n).toBeCloseTo(n0 - reach * Math.sin(phi), 12);
    expect(atHeadshell(9, 0)).toMatchObject({ part: "head" }); // it sits under the plate
    expect(Math.hypot(STYLUS.s, STYLUS.n)).toBeCloseTo(97.3, 0);
  });
});

describe("sample", () => {
  it("is empty away from the arm and is the same every time", () => {
    for (const [s, n] of [[200, 0], [30, 30], [-40, 0], [50, -40]] as const) expect(sample(s, n)).toBeNull();
    const grid: unknown[] = [];
    for (let s = -25; s <= 100; s += 0.7) for (let n = -35; n <= 12; n += 0.7) grid.push(sample(s, n));
    expect(grid.filter((m) => m !== null).length).toBeGreaterThan(300);
    const again: unknown[] = [];
    for (let s = -25; s <= 100; s += 0.7) for (let n = -35; n <= 12; n += 0.7) again.push(sample(s, n));
    expect(again).toEqual(grid);
  });

  it("names every part it can return", () => {
    const parts = new Set<string>();
    for (let s = -25; s <= 100; s += 0.25) {
      for (let n = -35; n <= 12; n += 0.25) {
        const material = sample(s, n);
        if (material) parts.add(material.part);
      }
    }
    expect([...parts].sort()).toEqual(
      ["cap-screw", "collar", "counterweight", "head", "hole", "lift", "pivot-cap", "screw", "stem", "tube", "yoke"].sort(),
    );
  });
});

// ---------------------------------------------------------------------------
// 5.34b: the per-pose renderer.

type Cell = { x: number; y: number; tone: number; part: string; outline?: boolean; knurled?: boolean };
const cellsAt = (degrees: number) => armCells(degrees) as Cell[];
const key = (x: number, y: number) => `${x},${y}`;
const byPixel = (cells: Cell[]) => new Map(cells.map((cell) => [key(cell.x, cell.y), cell]));

/** A frame that holds any pose, with the pivot pixel in the middle. */
const BIG = { w: 260, h: 260, anchor: { x: 130, y: 130 } };
const POSES = [0, 20, 37.5, 60, 90, -9.5, 135, 180, -45];
/** The poses in which the light is not nearly along the tube, so the lit side is well defined. */
const LIT_POSES = [0, 20, 37.5, 60, 90, -9.5];
const NEAR = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
] as const;

describe("armCells", () => {
  it("draws the arm as pixel offsets from the pivot pixel, the body first and then the outline", () => {
    const cells = cellsAt(0);
    const at = byPixel(cells);
    expect(at.get(key(0, 0))).toMatchObject({ part: "cap-screw", tone: INK });
    expect(cells.filter((cell) => !cell.outline).length).toBeGreaterThan(800);
    expect(cells.findIndex((cell) => cell.outline)).toBeGreaterThan(800);
  });

  it("turns clockwise on screen: at 90 degrees the tube runs left from the pivot, at 0 straight down", () => {
    const [down, left] = [byPixel(cellsAt(0)), byPixel(cellsAt(90))];
    expect(down.get(key(0, 20))).toMatchObject({ part: "tube" }); // s = 20, n = 0.7
    expect(left.get(key(-20, 0))).toMatchObject({ part: "tube" });
    expect(left.get(key(0, 20))).toBeUndefined();
  });

  it("is the same list every time and does not depend on a previous call", () => {
    const first = cellsAt(37.5);
    cellsAt(120);
    expect(cellsAt(37.5)).toEqual(first);
  });
});

describe.each(POSES)("the arm at %f degrees", (degrees) => {
  const cells = cellsAt(degrees);
  const at = byPixel(cells);
  const body = cells.filter((cell) => !cell.outline);
  const outline = cells.filter((cell) => cell.outline);
  const isBody = (x: number, y: number) => {
    const cell = at.get(key(x, y));
    return cell !== undefined && !cell.outline;
  };

  it("has a tube at least 5 px wide in both directions, closed on both sides by the outline", () => {
    const [d, e] = [
      [-Math.sin(degrees * RAD), Math.cos(degrees * RAD)],
      [Math.cos(degrees * RAD), Math.sin(degrees * RAD)],
    ];
    const s = 20;
    const [x, y] = [Math.round(s * d[0]! + tubeCentre(s) * e[0]!), Math.round(s * d[1]! + tubeCentre(s) * e[1]!)];
    expect(isBody(x, y)).toBe(true);
    for (const [ox, oy] of [[1, 0], [0, 1]] as const) {
      let [from, to] = [0, 0];
      while (isBody(x - (from + 1) * ox, y - (from + 1) * oy)) from++;
      while (isBody(x + (to + 1) * ox, y + (to + 1) * oy)) to++;
      expect(from + to + 1).toBeGreaterThanOrEqual(5);
      for (const end of [at.get(key(x - (from + 1) * ox, y - (from + 1) * oy)), at.get(key(x + (to + 1) * ox, y + (to + 1) * oy))]) {
        expect(end).toMatchObject({ outline: true, tone: INK });
      }
    }
  });

  it("has a continuous 1 px ink outline: every empty 4-neighbour of the arm is ink, and nothing else is", () => {
    expect(outline.length).toBeGreaterThan(250);
    for (const cell of body) {
      for (const [ox, oy] of NEAR) expect(at.has(key(cell.x + ox, cell.y + oy)), `${cell.x},${cell.y} + ${ox},${oy}`).toBe(true);
    }
    for (const cell of outline) {
      expect(cell.tone).toBe(INK);
      expect(NEAR.some(([ox, oy]) => isBody(cell.x + ox, cell.y + oy))).toBe(true);
    }
  });

  it("keeps the pivot pixel and its ink screw on the anchor, whatever the angle", () => {
    const canvas = armCanvas(degrees, BIG);
    for (const [ox, oy] of [[0, 0], ...NEAR]) expect(getPixel(canvas, BIG.anchor.x + ox!, BIG.anchor.y + oy!)).toBe(INK);
  });

  it("uses the four tones and nothing else", () => {
    const tones = new Set<number>(renderArm(degrees, BIG).px);
    expect([...tones].sort((a, b) => a - b)).toEqual([INK, SHADE, SAGE, MIST, CLEAR]);
  });

  it.runIf(LIT_POSES.includes(degrees))("keeps the light on the upper left of the tube while the arm turns", () => {
    const tube = body.filter((cell) => cell.part === "tube");
    const centroid = (list: Cell[]) => [
      list.reduce((sum, c) => sum + c.x, 0) / list.length,
      list.reduce((sum, c) => sum + c.y, 0) / list.length,
    ];
    const [all, lit, dark] = [centroid(tube), centroid(tube.filter((c) => c.tone === MIST)), centroid(tube.filter((c) => c.tone === SHADE))];
    expect(-(lit[0]! - all[0]!) - (lit[1]! - all[1]!)).toBeGreaterThan(0.3);
    expect(dark[0]! - all[0]! + (dark[1]! - all[1]!)).toBeGreaterThan(0.3);
  });
});

describe("the tones of the parts", () => {
  const at = byPixel(cellsAt(0));
  const tone = (x: number, y: number) => at.get(key(x, y))?.tone;

  it("darkens the counterweight's rear band and front ring by one tone", () => {
    // At 0 degrees pixel (dx, dy) is n = dx, s = dy; the body is sage on its axis and mist on its lit side.
    expect([tone(0, -15), tone(-3, -15)]).toEqual([SAGE, MIST]);
    expect([tone(0, -20), tone(-3, -20)]).toEqual([SHADE, SAGE]);
    expect([tone(0, -9), tone(-3, -9)]).toEqual([SHADE, SAGE]);
  });

  it.each([0, 60])("makes flat parts shade with a sage edge where the light grazes them, and fixed tones elsewhere (%f degrees)", (degrees) => {
    const cells = cellsAt(degrees);
    const map = byPixel(cells);
    const open = (x: number, y: number) => !map.has(key(x, y)) || map.get(key(x, y))!.outline;
    const heads = cells.filter((cell) => cell.part === "head");
    expect(heads.length).toBeGreaterThan(100);
    for (const head of heads) {
      const edge = open(head.x - 1, head.y) || open(head.x, head.y - 1);
      expect(head.tone, `${head.x},${head.y}`).toBe(edge ? SAGE : SHADE);
    }
    expect(new Set(heads.map((h) => h.tone))).toEqual(new Set([SAGE, SHADE]));
    for (const [part, expected] of [["hole", INK], ["screw", SAGE], ["lift", SHADE], ["pivot-cap", MIST]] as const) {
      const found = cells.filter((cell) => cell.part === part);
      expect(found.length, part).toBeGreaterThan(0);
      for (const cell of found) expect(cell.tone, part).toBe(expected);
    }
  });

  it("knurls the collar on the odd pixels of the frame's own lattice", () => {
    const canvas = armCanvas(37.5, BIG);
    const collar = cellsAt(37.5).filter((cell) => cell.part === "collar");
    expect(collar.length).toBeGreaterThan(20);
    const parities = new Set<number>();
    for (const cell of collar) {
      const [x, y] = [BIG.anchor.x + cell.x, BIG.anchor.y + cell.y];
      const darker = cell.tone === MIST ? SAGE : SHADE;
      expect(getPixel(canvas, x, y), `${x},${y}`).toBe((x + y) % 2 !== 0 ? darker : cell.tone);
      parities.add((x + y) % 2);
    }
    expect(parities.size).toBe(2);
  });
});

describe("armCanvas and renderArm", () => {
  it("place the arm by the anchor and refuse a frame that cuts it", () => {
    const canvas = armCanvas(0, BIG);
    expect([canvas.width, canvas.height]).toEqual([260, 260]);
    expect(getPixel(canvas, 0, 0)).toBe(CLEAR);
    expect(() => armCanvas(0, { w: 40, h: 40, anchor: { x: 20, y: 20 } })).toThrow(/does not hold/);
  });

  it("run the half-tone pass on the rendered frame", () => {
    const raw = armCanvas(37.5, BIG);
    const done = renderArm(37.5, BIG);
    expect(done.px).toEqual(halftoneCanvas(raw).px);
    const changed = Array.from<number>(raw.px).flatMap((tone, i) => (tone !== done.px[i] ? [i] : []));
    expect(changed.length).toBeGreaterThan(5);
    // Every changed pixel is now the checker: sage where (x + y) is even, shade where it is odd.
    for (const i of changed) expect(done.px[i]).toBe(((i % 260) + Math.floor(i / 260)) % 2 === 0 ? SAGE : SHADE);
  });

  it("are byte for byte the same every time (pinned SHA-256)", () => {
    const image = (degrees: number) => toImage(renderArm(degrees, BIG), palette);
    expect(pixelHash(image(37.5))).toBe(pixelHash(image(37.5)));
    expect(pixelHash(image(37.5))).not.toBe(pixelHash(image(38)));
    expect(pixelHash(image(37.5))).toBe("40ddfe0fb94cfe99b894552cf6253f887c3fc499b009589c87cd08857cb9c60b");
  });
});

// ---------------------------------------------------------------------------
// 5.34c: the poses and the frame.

const layout = readLayout();
const SPINDLE = {
  x: layout.anchors.spindle.x - layout.anchors.armPivot.x,
  y: layout.anchors.spindle.y - layout.anchors.armPivot.y,
};

/** The stylus after turning the arm `degrees`, as an offset from the pivot pixel: worked out here from the rotation. */
function stylusAt(degrees: number) {
  const [sin, cos] = [Math.sin(degrees * RAD), Math.cos(degrees * RAD)];
  return { x: -sin * STYLUS.s + cos * STYLUS.n, y: cos * STYLUS.s + sin * STYLUS.n };
}
const radiusAt = (degrees: number, spindle = SPINDLE) => {
  const at = stylusAt(degrees);
  return Math.hypot(at.x - spindle.x, at.y - spindle.y);
};
/** The smallest device x of the headshell's pixels at a pose. */
const headshellLeft = (degrees: number, armPivotX = layout.anchors.armPivot.x) =>
  Math.min(
    ...cellsAt(degrees)
      .filter((cell) => ["head", "hole", "screw", "lift"].includes(cell.part))
      .map((cell) => armPivotX + cell.x),
  );

describe("stylusAngle", () => {
  it.each([22, 26, 40, 58])("puts the stylus %d px from the spindle", (radius) => {
    const degrees = stylusAngle(layout, radius);
    expect(radiusAt(degrees)).toBeCloseTo(radius, 6);
  });

  it("is the first crossing, reached turning from the rest toward the record: a smaller radius needs a bigger turn", () => {
    const angles = [58, 50, 40, 30, 22].map((radius) => stylusAngle(layout, radius));
    expect([...angles]).toEqual([...angles].sort((a, b) => a - b));
    expect(new Set(angles).size).toBe(5);
    expect(angles[0]).toBeGreaterThan(0);
  });

  it("follows the layout: moving the spindle changes the turn", () => {
    const moved = structuredClone(layout);
    moved.anchors.spindle.x -= 6;
    expect(stylusAngle(moved, 40)).not.toBeCloseTo(stylusAngle(layout, 40), 1);
    expect(radiusAt(stylusAngle(moved, 40), { x: SPINDLE.x - 6, y: SPINDLE.y })).toBeCloseTo(40, 6);
  });

  it("refuses a radius the arm cannot reach", () => {
    expect(() => stylusAngle(layout, 500)).toThrow(/cannot reach/);
    expect(() => stylusAngle(layout, 1)).toThrow(/cannot reach/);
  });
});

describe("armPoses", () => {
  const poses = armPoses(layout);

  it("has 12 grooves, from the lead-in at 58 px to the last groove at 26 px, then the runout at 22 px", () => {
    expect(poses.groove).toHaveLength(12);
    const radii = [58, 58 - 32 / 11, 58 - 64 / 11, 58 - 96 / 11, 58 - 128 / 11, 58 - 160 / 11, 58 - 192 / 11, 58 - 224 / 11, 58 - 256 / 11, 58 - 288 / 11, 58 - 320 / 11, 26];
    poses.groove.forEach((degrees: number, i: number) => expect(Math.abs(radiusAt(degrees) - radii[i]!)).toBeLessThan(0.5));
    expect(Math.abs(radiusAt(poses.runout) - 22)).toBeLessThan(0.5);
    expect(layout.layers.label.w / 2 + RUNOUT_CLEARANCE).toBe(22);
    expect([...poses.groove]).toEqual([...poses.groove].sort((a, b) => a - b));
    expect(poses.runout).toBeGreaterThan(poses.groove[11]!);
  });

  it("keeps the angles to a hundredth of a degree", () => {
    for (const degrees of [...poses.groove, poses.runout, poses.rest, ...poses.swing]) {
      expect(Math.round(degrees * 100) / 100).toBe(degrees);
    }
  });

  it("rests at the smallest turn away from the record, in half degrees, that keeps the headshell clear of the platter", () => {
    const { platter } = layout.layers;
    const clear = platter.x + platter.w + 3;
    expect(clear).toBe(150);
    expect(poses.rest).toBeLessThan(0);
    expect(poses.rest * 2).toBe(Math.round(poses.rest * 2));
    expect(headshellLeft(poses.rest)).toBeGreaterThanOrEqual(clear);
    expect(headshellLeft(poses.rest + 0.5)).toBeLessThan(clear);
  });

  it("rests further out when the platter is wider", () => {
    const wider = structuredClone(layout);
    wider.layers.platter.w += 8;
    const rest = armPoses(wider).rest;
    expect(rest).toBeLessThan(armPoses(layout).rest);
    expect(headshellLeft(rest)).toBeGreaterThanOrEqual(158);
    expect(headshellLeft(rest + 0.5)).toBeLessThan(158);
  });

  it("has swing poses evenly spaced between the rest and the lead-in, at most 5 degrees apart", () => {
    const chain = [poses.rest, ...poses.swing, poses.groove[0]!];
    expect(poses.swing.length).toBeGreaterThanOrEqual(4);
    const gaps = chain.slice(1).map((degrees, i) => degrees - chain[i]!);
    for (const gap of gaps) expect(gap).toBeGreaterThan(0);
    for (const gap of gaps) expect(gap).toBeLessThanOrEqual(5 + 1e-9);
    for (const gap of gaps) expect(gap).toBeCloseTo(gaps[0]!, 1);
    // One pose fewer would leave a gap over 5 degrees.
    expect((poses.groove[0]! - poses.rest) / poses.swing.length).toBeGreaterThan(5);
  });

  it("orders the poses grooves 0-11, the runout, the rest, then the swing from the rest toward the record", () => {
    expect(poses.all).toEqual([...poses.groove, poses.runout, poses.rest, ...poses.swing]);
    expect(poses.all).toHaveLength(14 + poses.swing.length);
    expect(new Set(poses.all).size).toBe(poses.all.length);
    expect(poses.swing).toEqual([...poses.swing].sort((a: number, b: number) => a - b));
  });

  it("is pinned, so that a change to the geometry or the layout is deliberate", () => {
    expect(poses.groove).toEqual([14.22, 15.97, 17.71, 19.44, 21.17, 22.89, 24.61, 26.32, 28.04, 29.75, 31.47, 33.19]);
    expect([poses.runout, poses.rest]).toEqual([35.56, -9]);
    expect(poses.swing).toEqual([-4.36, 0.29, 4.93, 9.58]);
  });
});

describe("poseFrame", () => {
  const poses = armPoses(layout);
  const frame = poseFrame(layout);

  it("holds every pose, whole, and is tight: some pose touches each side", () => {
    const touched = { left: false, right: false, top: false, bottom: false };
    for (const degrees of poses.all) {
      for (const cell of cellsAt(degrees)) {
        const [x, y] = [frame.anchor.x + cell.x, frame.anchor.y + cell.y];
        expect(x >= 0 && y >= 0 && x < frame.w && y < frame.h, `${degrees}: ${x},${y}`).toBe(true);
        touched.left ||= x === 0;
        touched.right ||= x === frame.w - 1;
        touched.top ||= y === 0;
        touched.bottom ||= y === frame.h - 1;
      }
    }
    // The only slack allowed is the one column that fixes the lattice parity.
    expect(touched.right && touched.top && touched.bottom).toBe(true);
    expect(touched.left || frame.anchor.x === 1 + Math.max(...poses.all.flatMap((d: number) => cellsAt(d).map((c) => -c.x)))).toBe(true);
  });

  it("puts the pivot pixel on the (x + y) parity of armPivot, so the checker falls on the device lattice", () => {
    const { x, y } = layout.anchors.armPivot;
    expect((frame.anchor.x + frame.anchor.y) % 2).toBe((x + y) % 2);
  });

  it("renders every pose in it", () => {
    for (const degrees of poses.all) expect(() => renderArm(degrees, frame)).not.toThrow();
  });

  it("is pinned", () => {
    expect(frame).toEqual({ w: 101, h: 125, anchor: { x: 82, y: 23 } });
  });

  it("follows the layout: a longer reach to the spindle changes the sweep", () => {
    const moved = structuredClone(layout);
    moved.anchors.spindle.x -= 8;
    expect(poseFrame(moved)).not.toEqual(frame);
  });
});
