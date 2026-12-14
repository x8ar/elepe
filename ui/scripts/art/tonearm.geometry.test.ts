// @vitest-environment node
// The tonearm drawn from geometry (design.md, "Amendment: Tonearm from
// geometry"): the parts and their shading (5.34a), the per-pose renderer
// (5.34b) and the poses and frame (5.34c).
import { describe, expect, it } from "vitest";

import { CLEAR, INK, MIST, SAGE, SHADE, findOrphans, getPixel, toImage } from "./draw.mjs";
import { halftoneCanvas } from "./halftone.mjs";
import { readLayout } from "./layout.mjs";
import { findViolations, loadPalette } from "./palette.mjs";
import { pixelHash } from "./png.mjs";
import {
  COLLAR,
  GROOVE_COUNT,
  HEADSHELL,
  LIGHT,
  RUNOUT_CLEARANCE,
  STYLUS,
  YOKE_ANGLE,
  armCanvas,
  armCells,
  armPoses,
  cylinderTone,
  glossTone,
  grooveRadii,
  poseFrame,
  readMaster,
  renderArm,
  sample,
  stylusAngle,
  tubeCentre,
} from "./tonearm.mjs";

const RAD = Math.PI / 180;
const palette = loadPalette();
const TOLERANCE = 1e-9;

/** The angle, in degrees, between the tube's centre line at `s` and the arm's axis, taken from the centre line itself. */
const tubeAngle = (s: number) => Math.atan(-(tubeCentre(s + 1e-5) - tubeCentre(s - 1e-5)) / 2e-5) / RAD;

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

describe("glossTone", () => {
  const stripe = (across: number[]) => {
    const mist = Array.from({ length: 2001 }, (_, i) => -1 + i / 1000).filter((t) => glossTone(t, across) === MIST);
    return [Math.min(...mist), Math.max(...mist)] as const;
  };

  it("puts a mist stripe of fixed width where L . N peaks: at t = -0.69 across an arm that points down", () => {
    const [low, high] = stripe([1, 0]);
    expect((low + high) / 2).toBeCloseTo(-0.69, 1);
    expect(high - low).toBeCloseTo(0.44, 1);
    expect(glossTone(0, [1, 0])).toBe(SAGE);
    expect(glossTone(0.6, [1, 0])).toBe(SHADE);
  });

  it("follows the light as the arm turns, so the stripe is there at any pose", () => {
    for (const degrees of [-9.5, -5.5, 20, 60, 90, 130]) {
      const across = [Math.cos(degrees * RAD), Math.sin(degrees * RAD)];
      const [low, high] = stripe(across);
      expect(high - low, `${degrees}`).toBeCloseTo(0.44, 1);
      // The peak of L . N: the offset whose normal lies in the plane of the light and the across direction.
      const toward = LIGHT[0] * across[0]! + LIGHT[1] * across[1]!;
      expect((low + high) / 2, `${degrees}`).toBeCloseTo(toward / Math.hypot(toward, LIGHT[2]), 1);
    }
  });

  it("keeps a lit sage body: sage wherever L . N is above 0.42, shade below", () => {
    expect(glossTone(-1, [1, 0])).toBe(SAGE);
    expect(glossTone(0.4, [1, 0])).toBe(SHADE);
    expect(glossTone(0.2, [1, 0])).toBe(SAGE);
  });
});

describe("the counterweight, stem and pivot", () => {
  it("is a polished cylinder of half-width 7.5 from s -21 to -8", () => {
    expect(sample(-15, 0)).toMatchObject({ part: "counterweight", kind: "cylinder", t: 0, glossy: true, band: null });
    expect(sample(-15, 7.4)).toMatchObject({ part: "counterweight", t: 7.4 / 7.5 });
    expect(sample(-15, 7.6)).toBeNull();
    expect(sample(-21.1, 0)).toBeNull();
    expect(sample(-20.9, 0)).toMatchObject({ part: "counterweight" });
    expect(sample(-8.1, 0)).toMatchObject({ part: "counterweight" });
  });

  it("has rounded ends: a diagonal step of 3 px is cut from each of its four corners", () => {
    for (const [s, n] of [[-20.9, 7.4], [-20.9, -7.4], [-8.1, 7.4], [-8.1, -7.4], [-20.9, 4.8], [-20, 7.4], [-9, 7.4]] as const) {
      expect(sample(s, n), `${s}, ${n}`).toBeNull();
    }
    for (const [s, n] of [[-20.9, 4.4], [-17, 7.4], [-8.1, 4.4], [-12, 7.4], [-15, 7.4]] as const) {
      expect(sample(s, n), `${s}, ${n}`).toMatchObject({ part: "counterweight" });
    }
  });

  it("has a dark rear band and a dark front ring, each set off from the body by a 1 px ink groove", () => {
    expect(sample(-20, 0)).toMatchObject({ part: "counterweight", band: "rear" });
    expect(sample(-18.6, 0)).toMatchObject({ part: "counterweight", band: "rear" });
    expect(sample(-18.4, 0)).toMatchObject({ part: "weight-groove", kind: "flat", tone: INK });
    expect(sample(-17.6, 0)).toMatchObject({ part: "weight-groove", tone: INK });
    expect(sample(-17.4, 0)).toMatchObject({ part: "counterweight", band: null });
    expect(sample(-11.6, 0)).toMatchObject({ part: "counterweight", band: null });
    expect(sample(-11.4, 0)).toMatchObject({ part: "weight-groove", tone: INK });
    expect(sample(-10.6, 0)).toMatchObject({ part: "weight-groove", tone: INK });
    expect(sample(-10.4, 0)).toMatchObject({ part: "counterweight", band: "front" });
    expect(sample(-9, 0)).toMatchObject({ part: "counterweight", band: "front" });
  });

  it("joins the pivot with a stem of half-width 2.2 from s -8 to -3", () => {
    expect(sample(-7.9, 0)).toMatchObject({ part: "stem", kind: "cylinder", t: 0 });
    expect(sample(-5, 2.1)).toMatchObject({ part: "stem", t: 2.1 / 2.2 });
    expect(sample(-5, 2.3)).toBeNull();
  });

  it("has a round cap: an ink screw under radius 1.3, a mist ring to 2.7 and a shade rim to 3.6", () => {
    expect(sample(0, 0)).toMatchObject({ part: "cap-screw", kind: "flat", tone: INK });
    expect(sample(1.2, 0)).toMatchObject({ part: "cap-screw", tone: INK });
    expect(sample(1.4, 0)).toMatchObject({ part: "pivot-cap", kind: "flat", tone: MIST });
    expect(sample(0, 2.6)).toMatchObject({ part: "pivot-cap", tone: MIST });
    expect(sample(0, 2.8)).toMatchObject({ part: "cap-rim", kind: "flat", tone: SHADE });
    expect(sample(0, -3.5)).toMatchObject({ part: "cap-rim" });
    expect(sample(3.7, 0)).toBeNull();
  });
});

describe("the yoke bracket", () => {
  const [cos, sin] = [Math.cos(YOKE_ANGLE), Math.sin(YOKE_ANGLE)];
  /** The point `along` the bracket's axis and `across` it, in arm coordinates. */
  const onYoke = (along: number, across = 0) => sample(along * cos - across * sin, along * sin + across * cos);

  it("crosses the pivot diagonally, from the upper left of an arm that points down to its lower right", () => {
    expect(YOKE_ANGLE).toBeCloseTo(62 * RAD, 12);
    // Toward -s (up) and -n (left) on one side, +s (down) and +n (right) on the other.
    expect(onYoke(-6)).toMatchObject({ part: "yoke" });
    expect(-6 * cos).toBeLessThan(0);
    expect(-6 * sin).toBeLessThan(0);
    expect(onYoke(4)).toMatchObject({ part: "yoke" });
  });

  it("is longer toward the upper left: 11 px of bar there, 4 px the other way, with rounded ends", () => {
    expect(onYoke(-12.6)).toMatchObject({ part: "yoke" });
    expect(onYoke(-13)).toBeNull();
    expect(onYoke(5.6)).toMatchObject({ part: "yoke" });
    expect(onYoke(6)).toBeNull();
    // The end is round: the corner of a bar of this width would still be inside.
    expect(onYoke(-12.6, 1.4)).toBeNull();
  });

  it("is 3.6 px wide and shaded as a bright cylinder across its own axis", () => {
    expect(onYoke(-6, 1.7)).toMatchObject({ part: "yoke", kind: "cylinder", t: expect.closeTo(1.7 / 1.8, 9), bright: true });
    expect(onYoke(-6, -1.7)).toMatchObject({ part: "yoke", t: expect.closeTo(-1.7 / 1.8, 9) });
    expect(onYoke(-6, 1.9)).toBeNull();
    // The axis of the offset is the unit vector across the bar, in arm coordinates.
    const material = onYoke(-6, 0) as { axis: number[] };
    expect(material.axis[0]).toBeCloseTo(-sin, 12);
    expect(material.axis[1]).toBeCloseTo(cos, 12);
  });
});

describe("the tube", () => {
  it("follows a centre line that is nearly straight, drifts right, then bends once toward the record (a J)", () => {
    expect(tubeCentre(6)).toBeCloseTo(0, 12);
    expect(tubeCentre(30)).toBeCloseTo(1.2, 12);
    expect(tubeCentre(44)).toBeCloseTo(1.9, 12);
    expect(tubeCentre(43.9)).toBeCloseTo(0.05 * 37.9, 12);
    expect(tubeCentre(60)).toBeCloseTo(1.9 + 0.05 * 16 - 0.015 * 256, 12);
    expect(tubeCentre(75)).toBeCloseTo(1.9 + 0.05 * 31 - 0.015 * 961, 12);
    // Nearly straight for the first 38 px: never more than 1.9 off the axis.
    for (let s = 6; s <= 44; s += 1) expect(Math.abs(tubeCentre(s))).toBeLessThanOrEqual(1.9 + TOLERANCE);
    // Then one bend, always the same way: the centre line keeps moving toward the record.
    for (let s = 48; s <= 75; s += 1) expect(tubeCentre(s)).toBeLessThan(tubeCentre(s - 1));
  });

  it("bends gently, like the manual's figure: it starts at about 59% of the tube, ends 11 px off the axis and meets the collar at about 41 degrees", () => {
    // The tube runs from s = 6 (its straight run starts at the pivot cap) to the collar.
    const secondDifference = (s: number) => tubeCentre(s + 1) - 2 * tubeCentre(s) + tubeCentre(s - 1);
    let bendFrom = 7;
    while (Math.abs(secondDifference(bendFrom)) < 1e-9) bendFrom++;
    const share = (bendFrom - 6) / (COLLAR[0] - 6);
    expect(share).toBeGreaterThan(0.55);
    expect(share).toBeLessThan(0.62);
    expect(tubeCentre(COLLAR[1])).toBeLessThan(-10);
    expect(tubeCentre(COLLAR[1])).toBeGreaterThan(-12);
    expect(tubeAngle(COLLAR[1])).toBeGreaterThan(35);
    expect(tubeAngle(COLLAR[1])).toBeLessThan(42);
    // The angle to the arm's axis grows steadily through the bend.
    for (let s = 46; s <= 75; s += 1) expect(tubeAngle(s)).toBeGreaterThan(tubeAngle(s - 1));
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
  it("continues the tube's end direction at the collar, with a small offset angle toward the record: no elbow", () => {
    const offset = HEADSHELL.phi / RAD - tubeAngle(COLLAR[1]);
    expect(offset).toBeGreaterThanOrEqual(2);
    expect(offset).toBeLessThanOrEqual(4);
    expect(HEADSHELL.phi / RAD).toBeGreaterThan(35);
  });

  it("starts from the end of the collar, is 24 long and 8.4 wide", () => {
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

  it("carries a finger-lift wire on the outer side of the plate, away from the record: 2 px thick, about 6 px long, angled forward", () => {
    const { halfWidth } = HEADSHELL;
    // Outside the plate, along the line from (4, 3.5) to (7.4, 9.4) in headshell coordinates.
    expect(atHeadshell(5.5, 6.25)).toMatchObject({ part: "lift", kind: "flat", tone: SHADE });
    expect(atHeadshell(5.5, 6.25)).not.toHaveProperty("lit", true);
    expect(atHeadshell(6.3, 6.25)).toMatchObject({ part: "lift" }); // 0.7 off the line
    expect(atHeadshell(6.7, 6.25)).toMatchObject({ part: "lift" }); // 1.05 off the line at most
    expect(atHeadshell(7.2, 6.25)).toBeNull(); // 1.5 off the line
    expect(atHeadshell(6.9, 8.9)).toMatchObject({ part: "lift" });
    expect(atHeadshell(7.8, 10.4)).toBeNull(); // past the tip
    expect(6.25).toBeGreaterThan(halfWidth);
    // Not on the record side, and not behind where it starts.
    expect(atHeadshell(5.5, -6.25)).toBeNull();
    expect(atHeadshell(5.5, -(halfWidth + 2))).toBeNull();
    expect(atHeadshell(1, halfWidth + 3)).toBeNull();
  });
});

describe("the stylus", () => {
  it("is on the headshell axis, 0.75 of the half-length from its centre toward the front", () => {
    const { phi, s0, n0, halfLength } = HEADSHELL;
    const reach = 0.75 * halfLength;
    expect(STYLUS.s).toBeCloseTo(s0 + reach * Math.cos(phi), 12);
    expect(STYLUS.n).toBeCloseTo(n0 - reach * Math.sin(phi), 12);
    expect(atHeadshell(9, 0)).toMatchObject({ part: "head" }); // it sits under the plate
    expect(Math.hypot(STYLUS.s, STYLUS.n)).toBeCloseTo(93.6, 0);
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
      ["cap-rim", "cap-screw", "collar", "counterweight", "head", "hole", "lift", "pivot-cap", "screw", "stem", "tube", "weight-groove", "yoke"].sort(),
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

  it("shades the counterweight as a polished cylinder: sage with a narrow mist highlight, shade on its dark side", () => {
    // At 0 degrees pixel (dx, dy) is n = dx, s = dy, so the offset across the body is dx / 7.5.
    expect([-7, -4, 0, 4].map((x) => tone(x, -15))).toEqual([SAGE, MIST, SAGE, SHADE]);
  });

  it("darkens the rear band and the front ring one tone, and the grooves between them are ink", () => {
    expect([-4, 0, 4].map((x) => tone(x, -20))).toEqual([SAGE, SHADE, SHADE]);
    expect([-4, 0, 4].map((x) => tone(x, -9))).toEqual([SAGE, SHADE, SHADE]);
    for (const y of [-18, -11]) for (const x of [-6, 0, 6]) expect(tone(x, y), `${x},${y}`).toBe(INK);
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
    for (const [part, expected] of [["hole", INK], ["screw", SAGE], ["lift", SHADE], ["pivot-cap", MIST], ["cap-rim", SHADE], ["weight-groove", INK]] as const) {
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

/** The unit screen vectors of the arm's +s (along) and +n (across) after turning `degrees`. */
const axesAt = (degrees: number) => ({
  along: [-Math.sin(degrees * RAD), Math.cos(degrees * RAD)] as const,
  across: [Math.cos(degrees * RAD), Math.sin(degrees * RAD)] as const,
});
const dot = (a: readonly number[], b: readonly number[]) => a[0]! * b[0]! + a[1]! * b[1]!;

describe("the look of the parts at every pose (G2 round 2)", () => {
  const poses = armPoses(readLayout());
  const spindle = {
    x: readLayout().anchors.spindle.x - readLayout().anchors.armPivot.x,
    y: readLayout().anchors.spindle.y - readLayout().anchors.armPivot.y,
  };
  const SEEN = [poses.rest, poses.groove[5]!, poses.runout, ...POSES];

  it.each([poses.rest, poses.groove[5]!, poses.groove[0]!, poses.runout])(
    "puts the finger lift on the side of the headshell away from the spindle (%f degrees)",
    (degrees) => {
      const { along, across } = axesAt(degrees);
      const { phi } = HEADSHELL;
      // The unit vector across the headshell on screen, pointing to its outer (+n) side.
      const outward = [Math.sin(phi) * along[0] + Math.cos(phi) * across[0], Math.sin(phi) * along[1] + Math.cos(phi) * across[1]];
      const centre = [HEADSHELL.s0 * along[0] + HEADSHELL.n0 * across[0], HEADSHELL.s0 * along[1] + HEADSHELL.n0 * across[1]];
      const wire = cellsAt(degrees).filter((cell) => cell.part === "lift");
      expect(wire.length).toBeGreaterThan(8);
      for (const cell of wire) expect(dot([cell.x - centre[0]!, cell.y - centre[1]!], outward)).toBeGreaterThan(HEADSHELL.halfWidth - 1.2);
      const spindleSide = dot([spindle.x - centre[0]!, spindle.y - centre[1]!], outward);
      expect(spindleSide).toBeLessThan(0);
    },
  );

  it.each(SEEN)("draws the finger lift as a part, not a stray line: at least 12 body pixels and a pixel 2 wide (%f degrees)", (degrees) => {
    const cells = cellsAt(degrees);
    const wire = cells.filter((cell) => cell.part === "lift");
    expect(wire.length).toBeGreaterThanOrEqual(12);
    const at = byPixel(cells);
    // A one pixel diagonal line has no wire pixel with two wire neighbours: this one is a body of its own.
    const joined = wire.filter((cell) => NEAR.filter(([ox, oy]) => at.get(key(cell.x + ox, cell.y + oy))?.part === "lift").length >= 2);
    expect(joined.length).toBeGreaterThanOrEqual(3);
  });

  it.each(SEEN)("keeps the yoke and the cap in one piece, with the long end of the bracket to the upper left (%f degrees)", (degrees) => {
    const cells = cellsAt(degrees);
    const mechanism = cells.filter((cell) => ["yoke", "pivot-cap", "cap-rim", "cap-screw"].includes(cell.part));
    expect(mechanism.filter((cell) => cell.part === "yoke").length).toBeGreaterThan(20);
    // One 4-connected piece.
    const keys = new Set(mechanism.map((cell) => key(cell.x, cell.y)));
    const seen = new Set<string>([key(0, 0)]);
    const queue = [[0, 0]];
    while (queue.length > 0) {
      const [x, y] = queue.pop()!;
      for (const [ox, oy] of NEAR) {
        const next = key(x! + ox, y! + oy);
        if (keys.has(next) && !seen.has(next)) {
          seen.add(next);
          queue.push([x! + ox, y! + oy]);
        }
      }
    }
    expect(seen.size).toBe(keys.size);
    // Extent along the bracket's axis, back (negative) and front (positive).
    const { along, across } = axesAt(degrees);
    const axis = [Math.cos(YOKE_ANGLE) * along[0] + Math.sin(YOKE_ANGLE) * across[0], Math.cos(YOKE_ANGLE) * along[1] + Math.sin(YOKE_ANGLE) * across[1]];
    const offsets = cells.filter((cell) => cell.part === "yoke").map((cell) => dot([cell.x, cell.y], axis));
    expect(-Math.min(...offsets)).toBeGreaterThan(Math.max(...offsets) + 4);
    expect(-Math.min(...offsets)).toBeGreaterThan(10);
    // The upper left of an arm that points down: the long end is above the pivot.
    if (Math.abs(degrees) < 15) expect(axis[0]! * Math.min(...offsets)).toBeLessThan(0);
  });

  it.each(SEEN)("is not a symmetric cross: the cap is round and stands out from the yoke by its rim (%f degrees)", (degrees) => {
    const cells = cellsAt(degrees);
    const cap = cells.filter((cell) => ["pivot-cap", "cap-rim", "cap-screw"].includes(cell.part));
    expect(cap.length).toBeGreaterThanOrEqual(30);
    for (const cell of cap) expect(Math.hypot(cell.x, cell.y)).toBeLessThanOrEqual(3.6 + Math.SQRT1_2 + 0.01);
    expect(new Set(cap.map((cell) => cell.tone))).toEqual(new Set([INK, MIST, SHADE]));
  });

  it.each([0, 20, 60, 90, -9.5])("makes the counterweight a cylinder: bands, grooves, one narrow highlight and not a pale box (%f degrees)", (degrees) => {
    const weight = cellsAt(degrees).filter((cell) => cell.part === "counterweight" || cell.part === "weight-groove");
    const body = weight.filter((cell) => cell.part === "counterweight");
    expect(body.length).toBeGreaterThanOrEqual(120);
    expect(weight.filter((cell) => cell.tone === INK).length).toBeGreaterThanOrEqual(12);
    const mist = body.filter((cell) => cell.tone === MIST).length;
    expect(mist).toBeGreaterThanOrEqual(8);
    expect(mist / body.length).toBeLessThan(0.3);
    // The mist is in the middle ring of the body, never in a band (the bands sit at the dark tones).
    expect(body.filter((cell) => cell.tone === SHADE).length / body.length).toBeGreaterThan(0.25);
  });

  it("keeps its size, 15 x 14 px", () => {
    const xs = cellsAt(0).filter((cell) => cell.part === "counterweight");
    const [left, right, top, bottom] = [Math.min(...xs.map((c) => c.x)), Math.max(...xs.map((c) => c.x)), Math.min(...xs.map((c) => c.y)), Math.max(...xs.map((c) => c.y))];
    expect([right - left + 1, bottom - top + 1]).toEqual([15, 14]);
  });
});

describe("orphan pixels (G2 round 2)", () => {
  const poses = armPoses(readLayout());
  const frame = poseFrame(readLayout());

  it.each([...poses.all, 60, 90, 37.5])("leaves no sage, shade or mist pixel without a neighbour of its own tone (%f degrees)", (degrees) => {
    const canvas = renderArm(degrees, degrees > 40 || degrees === 37.5 ? BIG : frame);
    for (const tone of [SHADE, SAGE, MIST]) expect(findOrphans(canvas, tone), `tone ${tone}`).toEqual([]);
  });

  it("keeps the arm whole: closing orphans changes a few pixels and never the silhouette", () => {
    const raw = armCanvas(poses.rest, frame);
    const done = renderArm(poses.rest, frame);
    const changed = Array.from<number>(raw.px).filter((tone, i) => tone !== done.px[i]);
    expect(changed.length).toBeGreaterThan(8);
    for (let i = 0; i < raw.px.length; i++) expect(raw.px[i] === CLEAR).toBe(done.px[i] === CLEAR);
  });
});

describe("armCanvas and renderArm", () => {
  it("place the arm by the anchor and refuse a frame that cuts it", () => {
    const canvas = armCanvas(0, BIG);
    expect([canvas.width, canvas.height]).toEqual([260, 260]);
    expect(getPixel(canvas, 0, 0)).toBe(CLEAR);
    expect(() => armCanvas(0, { w: 40, h: 40, anchor: { x: 20, y: 20 } })).toThrow(/does not hold/);
  });

  it("run the half-tone pass on the rendered frame, then close the orphans it leaves", () => {
    const raw = armCanvas(37.5, BIG);
    const halftoned = halftoneCanvas(raw);
    const done = renderArm(37.5, BIG);
    const changed = Array.from<number>(raw.px).flatMap((tone, i) => (tone !== halftoned.px[i] ? [i] : []));
    expect(changed.length).toBeGreaterThan(5);
    // Every pixel the half-tone pass changed is now the checker: sage where (x + y) is even, shade where it is odd.
    for (const i of changed) expect(halftoned.px[i]).toBe(((i % 260) + Math.floor(i / 260)) % 2 === 0 ? SAGE : SHADE);
    // Closing orphans touches only a few of the remaining pixels.
    const closed = Array.from<number>(halftoned.px).filter((tone, i) => tone !== done.px[i]);
    expect(closed.length).toBeGreaterThan(0);
    expect(closed.length).toBeLessThan(40);
  });

  it("are byte for byte the same every time (pinned SHA-256)", () => {
    const image = (degrees: number) => toImage(renderArm(degrees, BIG), palette);
    expect(pixelHash(image(37.5))).toBe(pixelHash(image(37.5)));
    expect(pixelHash(image(37.5))).not.toBe(pixelHash(image(38)));
    expect(pixelHash(image(37.5))).toBe("5238433836a094fea9e7889a0ccbfdbedd855f29a66f714fe4b88248145062d4");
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
    expect(poses.swing.length).toBeGreaterThanOrEqual(3);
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
    expect(poses.groove).toEqual([12.37, 14.16, 15.95, 17.74, 19.52, 21.31, 23.09, 24.87, 26.65, 28.45, 30.25, 32.07]);
    expect([poses.runout, poses.rest]).toEqual([34.62, -7]);
    expect(poses.swing).toEqual([-2.16, 2.68, 7.53]);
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
    expect(frame).toEqual({ w: 95, h: 121, anchor: { x: 77, y: 22 } });
  });

  it("follows the layout: a longer reach to the spindle changes the sweep", () => {
    const moved = structuredClone(layout);
    moved.anchors.spindle.x -= 8;
    expect(poseFrame(moved)).not.toEqual(frame);
  });
});

// ---------------------------------------------------------------------------
// 5.34k: what the rotsprite arm left behind and what stays.

describe("grooveRadii", () => {
  it("are 12 radii in equal steps from the lead-in at 58 to the last groove at 26 (the ring band)", () => {
    const radii = grooveRadii();
    expect(GROOVE_COUNT).toBe(12);
    expect(radii).toHaveLength(12);
    expect(radii[0]).toBe(58);
    expect(radii.at(-1)).toBe(26);
    const steps = radii.slice(1).map((radius, i) => radii[i]! - radius);
    for (const step of steps) expect(step).toBeCloseTo(32 / 11, 9);
  });
});

describe("the target-light masters", () => {
  // The pixels the maintainer approved as the masters of the lamp; changing one is a deliberate act.
  const PINNED = {
    "target-light-off": { width: 8, height: 12, hash: "50398256b9735d25691feffccdf4dfc478d1f15c7a82177d33a54f26226c2c6c" },
    "target-light-on": { width: 8, height: 12, hash: "ab9366ba6fc6b6af38c2bed7e9ef08a4f950c9293395e3f8cb5596b0e8e0de31" },
  };

  it.each(Object.entries(PINNED))("%s is the approved size, in the palette, with its pinned pixels", (name, { width, height, hash }) => {
    const image = readMaster(name);
    expect([image.width, image.height]).toEqual([width, height]);
    expect(findViolations(image, palette)).toEqual([]);
    expect(pixelHash(image)).toBe(hash);
  });

  it("refuses a master that does not exist", () => {
    expect(() => readMaster("no-such-master")).toThrow(/no-such-master/);
  });
});

describe("the rotsprite arm is retired", () => {
  it("leaves no master reader or master angle in the tonearm module", async () => {
    const module = await import("./tonearm.mjs");
    for (const name of ["MASTER", "ANCHOR_PIXEL", "armGeometry", "angleForRadius", "armAngles", "armDownAngles", "armUpAngles"]) {
      expect(Object.keys(module), name).not.toContain(name);
    }
  });

  it("no longer has the arm master among the retouched masters", () => {
    expect(() => readMaster("arm-master")).toThrow(/arm-master/);
  });
});
