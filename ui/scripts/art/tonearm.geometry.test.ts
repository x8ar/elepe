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
  liftOffset,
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
  it("is a polished cylinder of half-width 7 from s -21 to -8", () => {
    expect(sample(-15, 0)).toMatchObject({ part: "counterweight", kind: "cylinder", t: 0, glossy: true, band: null });
    expect(sample(-15, 6.9)).toMatchObject({ part: "counterweight", t: 6.9 / 7 });
    expect(sample(-15, 7.1)).toBeNull();
    expect(sample(-21.1, 0)).toBeNull();
    expect(sample(-20.9, 0)).toMatchObject({ part: "counterweight" });
    expect(sample(-8.1, 0)).toMatchObject({ part: "counterweight" });
  });

  it("has rounded ends: a diagonal step of 3 px is cut from each of its four corners", () => {
    for (const [s, n] of [[-20.9, 6.9], [-20.9, -6.9], [-8.1, 6.9], [-8.1, -6.9], [-20.9, 4.4], [-20, 6.9], [-9, 6.9]] as const) {
      expect(sample(s, n), `${s}, ${n}`).toBeNull();
    }
    for (const [s, n] of [[-20.9, 3.9], [-17, 6.9], [-8.1, 3.9], [-12, 6.9], [-15, 6.9]] as const) {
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

  it("joins the pivot with a stem of half-width 1.6 from s -8 to -3", () => {
    expect(sample(-7.9, 0)).toMatchObject({ part: "stem", kind: "cylinder", t: 0 });
    expect(sample(-5, 1.5)).toMatchObject({ part: "stem", t: 1.5 / 1.6 });
    expect(sample(-5, 1.7)).toBeNull();
  });

  it("has a round cap: an ink screw under radius 1.0, a mist ring to 2.2 and a shade rim to 3.0", () => {
    expect(sample(0, 0)).toMatchObject({ part: "cap-screw", kind: "flat", tone: INK });
    expect(sample(0.9, 0)).toMatchObject({ part: "cap-screw", tone: INK });
    expect(sample(1.1, 0)).toMatchObject({ part: "pivot-cap", kind: "flat", tone: MIST });
    expect(sample(0, 2.1)).toMatchObject({ part: "pivot-cap", tone: MIST });
    expect(sample(0, 2.3)).toMatchObject({ part: "cap-rim", kind: "flat", tone: SHADE });
    expect(sample(0, -2.9)).toMatchObject({ part: "cap-rim" });
    expect(sample(3.1, 0)).toBeNull();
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

  it("is longer toward the upper left: 9 px of bar there, 4 px the other way, with rounded ends", () => {
    expect(onYoke(-10.2)).toMatchObject({ part: "yoke" });
    expect(onYoke(-10.6)).toBeNull();
    expect(onYoke(5.2)).toMatchObject({ part: "yoke" });
    expect(onYoke(5.6)).toBeNull();
    // The end is round: the corner of a bar of this width would still be inside.
    expect(onYoke(-10.2, 1)).toBeNull();
  });

  it("is 2.8 px wide and shaded as a bright cylinder across its own axis", () => {
    expect(onYoke(-6, 1.3)).toMatchObject({ part: "yoke", kind: "cylinder", t: expect.closeTo(1.3 / 1.4, 9), bright: true });
    expect(onYoke(-6, -1.3)).toMatchObject({ part: "yoke", t: expect.closeTo(-1.3 / 1.4, 9) });
    expect(onYoke(-6, 1.5)).toBeNull();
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
    expect(tubeCentre(47)).toBeCloseTo(2.05, 12);
    expect(tubeCentre(46.9)).toBeCloseTo(0.05 * 40.9, 12);
    expect(tubeCentre(60)).toBeCloseTo(2.05 + 0.05 * 13 - 0.0145 * 169, 12);
    expect(tubeCentre(79)).toBeCloseTo(2.05 + 0.05 * 32 - 0.0145 * 1024, 12);
    // Nearly straight for the first 41 px: never more than 2.05 off the axis.
    for (let s = 6; s <= 47; s += 1) expect(Math.abs(tubeCentre(s))).toBeLessThanOrEqual(2.05 + TOLERANCE);
    // Then one bend, always the same way: the centre line keeps moving toward the record.
    for (let s = 51; s <= 79; s += 1) expect(tubeCentre(s)).toBeLessThan(tubeCentre(s - 1));
  });

  it("bends gently, like the manual's figure: it starts at about 61% of the tube, ends 11.2 px off the axis and meets the collar at about 41.3 degrees", () => {
    // The tube runs from s = 6 (its straight run starts at the pivot cap) to the collar.
    const secondDifference = (s: number) => tubeCentre(s + 1) - 2 * tubeCentre(s) + tubeCentre(s - 1);
    let bendFrom = 7;
    while (Math.abs(secondDifference(bendFrom)) < 1e-9) bendFrom++;
    const share = (bendFrom - 6) / (COLLAR[0] - 6);
    expect(share).toBeGreaterThan(0.57);
    expect(share).toBeLessThan(0.65);
    expect(tubeCentre(COLLAR[1])).toBeCloseTo(-11.2, 1);
    expect(tubeAngle(COLLAR[1])).toBeCloseTo(41.3, 1);
    // The angle to the arm's axis grows steadily through the bend.
    for (let s = 49; s <= 79; s += 1) expect(tubeAngle(s)).toBeGreaterThan(tubeAngle(s - 1));
  });

  it("is slim, radius 1.3 from s = 4 to the collar, shaded as a cylinder", () => {
    expect(sample(30, tubeCentre(30))).toMatchObject({ part: "tube", kind: "cylinder", t: 0 });
    expect(sample(30, tubeCentre(30) + 1.2)).toMatchObject({ part: "tube", t: expect.closeTo(1.2 / 1.3, 9) });
    expect(sample(30, tubeCentre(30) - 1.2)).toMatchObject({ part: "tube", t: expect.closeTo(-1.2 / 1.3, 9) });
    expect(sample(30, tubeCentre(30) + 1.4)).toBeNull();
    expect(sample(4.1, tubeCentre(4.1))).toMatchObject({ part: "tube" });
  });

  it("has a plain collar of radius 2.1 from s 74 to 79, one tone darker than the tube and without a knurl", () => {
    expect(COLLAR).toEqual([74, 79]);
    expect(sample(73.9, tubeCentre(73.9))).toMatchObject({ part: "tube" });
    const collar = sample(74.1, tubeCentre(74.1));
    expect(collar).toMatchObject({ part: "collar", kind: "cylinder", band: "collar" });
    expect(collar).not.toHaveProperty("knurled");
    expect(sample(76, tubeCentre(76) + 2)).toMatchObject({ part: "collar", t: expect.closeTo(2 / 2.1, 9) });
    expect(sample(76, tubeCentre(76) + 2.2)).toBeNull();
  });
});

describe("the headshell end, in seven sections (G2 round 2, follow-up)", () => {
  /** Headshell coordinates: `u` from the end of the collar along phi, `w` across it, +w the outer side. */
  const SECTIONS = [
    { part: "neck", from: 0, to: 2, half: 1.6 },
    { part: "plate", from: 2, to: 15, half: 3.2 },
    { part: "cartridge", from: 16, to: 19, half: 2.1 },
    { part: "guard", from: 20, to: 21.5, half: 1.1 },
  ] as const;
  /** The 1 px ink seams: between the plate and the cartridge, and between the cartridge and the guard. */
  const SEAMS = [
    { from: 15, to: 16, half: 3.2 },
    { from: 19, to: 20, half: 2.1 },
  ] as const;
  /** The plate's three 1 px ink holes sit on the axis at these `u`. */
  const HOLES = [5, 8, 11] as const;

  it("continues the tube's end direction at the collar, with a 3 degree offset angle toward the record: no elbow", () => {
    expect(HEADSHELL.phi / RAD - tubeAngle(COLLAR[1])).toBeCloseTo(3, 6);
    expect(HEADSHELL.phi / RAD).toBeCloseTo(44.3, 1);
    // Its back end is the end of the collar, on the tube's centre line.
    expect(HEADSHELL.s0).toBeCloseTo(COLLAR[1], 9);
    expect(HEADSHELL.n0).toBeCloseTo(tubeCentre(COLLAR[1]), 9);
  });

  it.each(SECTIONS)("has the $part from u $from to $to with half-width $half", ({ part, from, to, half }) => {
    const middle = (from + to) / 2;
    // The plate's axis carries the holes: probe it beside the axis.
    const beside = part === "plate" ? 1.5 : 0;
    expect(atHeadshell(middle, beside)).toMatchObject({ part });
    expect(atHeadshell(from + 0.2, half - 0.1)).toMatchObject({ part });
    expect(atHeadshell(middle, half + 0.1)).not.toMatchObject({ part });
    expect(atHeadshell(middle, -half - 0.1)).not.toMatchObject({ part });
    expect(atHeadshell(to - 0.2, beside)).toMatchObject({ part });
  });

  it.each(SEAMS)("has an ink seam from u $from to $to, as wide as the section behind it ($half)", ({ from, to, half }) => {
    const middle = (from + to) / 2;
    expect(atHeadshell(middle, 0)).toMatchObject({ part: "seam", kind: "flat", tone: INK });
    expect(atHeadshell(middle, half - 0.1)).toMatchObject({ part: "seam" });
    expect(atHeadshell(middle, -half + 0.1)).toMatchObject({ part: "seam" });
    expect(atHeadshell(middle, half + 0.1)).not.toMatchObject({ part: "seam" });
    // Its two edges touch the sections on either side: a 1 px line between them.
    expect(atHeadshell(from - 0.1, 0)).not.toMatchObject({ part: "seam" });
    expect(atHeadshell(to + 0.1, 0)).not.toMatchObject({ part: "seam" });
  });

  it("has the neck as a bright cylinder, the plate flat shade with a lit sage edge, the cartridge sage with a lit mist edge and the guard flat shade", () => {
    expect(atHeadshell(1, 1.5)).toMatchObject({ part: "neck", kind: "cylinder", bright: true, t: expect.closeTo(1.5 / 1.6, 9) });
    expect(atHeadshell(6.5, 0)).toMatchObject({ part: "plate", kind: "flat", tone: SHADE, lit: true });
    expect(atHeadshell(17.5, 0)).toMatchObject({ part: "cartridge", kind: "flat", tone: SAGE, lit: true, edge: MIST });
    expect(atHeadshell(20.7, 0)).toMatchObject({ part: "guard", kind: "flat", tone: SHADE });
  });

  it.each(HOLES)("drills a 1 px ink hole in the plate on the axis at u %f", (u) => {
    expect(atHeadshell(u, 0)).toMatchObject({ part: "hole", kind: "flat", tone: INK });
    expect(atHeadshell(u + 0.7, 0.7)).toMatchObject({ part: "hole" });
    // A hole is small, 1.5 across: a point 0.8 along or across is the plate again.
    expect(atHeadshell(u + 0.8, 0)).toMatchObject({ part: "plate" });
    expect(atHeadshell(u, 0.8)).toMatchObject({ part: "plate" });
  });

  it("has exactly three holes and no other mark on the plate: everything else on it is plain shade", () => {
    const found = new Set<number>();
    for (let u = 2.2; u < 15; u += 0.1) {
      for (let w = -3.1; w <= 3.1; w += 0.1) {
        const at = atHeadshell(u, w);
        if (at?.part === "hole") found.add(HOLES.findIndex((h) => Math.abs(u - h) < 0.76));
        else expect(at, `${u}, ${w}`).toMatchObject({ part: "plate" });
      }
    }
    expect([...found].sort()).toEqual([0, 1, 2]);
  });

  it("is slim: neck 3.2, plate 6.4, cartridge 4.2 and guard 2.2 wide, narrowing toward the tip (plate > cartridge > guard), the plate long and the cartridge short", () => {
    const widths = SECTIONS.map(({ half }) => 2 * half);
    expect(widths).toEqual([3.2, 6.4, 4.2, 2.2]);
    expect(widths[1]).toBeGreaterThan(widths[2]! + 1.5);
    expect(widths[2]).toBeGreaterThan(widths[3]! + 1.5);
    expect(SECTIONS[1].to - SECTIONS[1].from).toBe(13);
    expect(SECTIONS[2].to - SECTIONS[2].from).toBe(3);
  });

  it("carries a slim finger lever on the outer side of the plate, near the front, angled forward and out (40 to 65 degrees from the axis), and short", () => {
    const { phi } = HEADSHELL;
    expect(phi).toBeGreaterThan(0);
    const points: Array<[number, number]> = [];
    for (let u = 6; u <= 17; u += 0.1) {
      for (let w = 2; w <= 12; w += 0.1) if (atHeadshell(u, w)?.part === "lift") points.push([u, w]);
    }
    expect(points.length).toBeGreaterThan(20);
    // Only on the outer side, clear of the plate and of the cartridge.
    for (const [, w] of points) expect(w).toBeGreaterThan(3.2);
    expect(Math.min(...points.map(([u]) => u))).toBeGreaterThan(8);
    // Forward-out: the front end of the lever is farther out than its rear end.
    const [rear, front] = [points.filter(([u]) => u < 11.6), points.filter(([u]) => u > 12.2)];
    const mean = (list: Array<[number, number]>, i: 0 | 1) => list.reduce((sum, p) => sum + p[i], 0) / list.length;
    const angle = Math.atan2(mean(front, 1) - mean(rear, 1), mean(front, 0) - mean(rear, 0)) / RAD;
    expect(angle).toBeGreaterThan(40);
    expect(angle).toBeLessThan(65);
    // Short, and slim.
    const length = Math.hypot(
      Math.max(...points.map(([u]) => u)) - Math.min(...points.map(([u]) => u)),
      Math.max(...points.map(([, w]) => w)) - Math.min(...points.map(([, w]) => w)),
    );
    expect(length).toBeLessThan(9);
    expect(atHeadshell(10.75, 6.1)).toMatchObject({ part: "lift", kind: "flat" });
    expect(atHeadshell(11.8, 7.84)).toMatchObject({ part: "lift" });
    expect(atHeadshell(11.61, 5.58)).toBeNull(); // 1 px off the line
    expect(atHeadshell(13.22, 10.2)).toBeNull(); // past the tip
    // Not on the record side, and not behind where it starts.
    expect(atHeadshell(10.75, -6.1)).toBeNull();
    expect(atHeadshell(7, 6.1)).toBeNull();
    // It leaves the cartridge clear.
    expect(atHeadshell(16, 5)).toBeNull();
  });
});

describe("the stylus", () => {
  it("is the needle tip: on the headshell axis at u 23, 99.3 px from the pivot", () => {
    const { phi, s0, n0 } = HEADSHELL;
    expect(STYLUS.s).toBeCloseTo(s0 + 23 * Math.cos(phi), 12);
    expect(STYLUS.n).toBeCloseTo(n0 - 23 * Math.sin(phi), 12);
    expect(Math.hypot(STYLUS.s, STYLUS.n)).toBeGreaterThan(98.8);
    expect(Math.hypot(STYLUS.s, STYLUS.n)).toBeLessThan(99.8);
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
      ["cap-rim", "cap-screw", "cartridge", "collar", "counterweight", "guard", "hole", "lift", "neck", "pivot-cap", "plate", "seam", "stem", "tube", "weight-groove", "yoke"].sort(),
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
/** The poses in which the light is not nearly along the tube and the slim tube (about 2.6 px) leaves a lit side that is well defined. */
const LIT_POSES = [20, 37.5, 60, 90, -9.5];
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
    expect(cells.filter((cell) => !cell.outline).length).toBeGreaterThan(500);
    expect(cells.findIndex((cell) => cell.outline)).toBeGreaterThan(500);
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

  it("has a slim tube, 2 to 4 px across (a slab 1 px long at s = 20), closed on both sides by the outline", () => {
    const { along } = axesAt(degrees);
    const slab = body.filter((cell) => cell.part === "tube" && Math.abs(dot([cell.x, cell.y], along) - 20) <= 0.5);
    expect(slab.length).toBeGreaterThanOrEqual(2);
    expect(slab.length).toBeLessThanOrEqual(4);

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
      expect(from + to + 1).toBeGreaterThanOrEqual(2);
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

  it("keeps the pivot pixel and its single ink screw on the anchor, in a mist ring, whatever the angle", () => {
    const canvas = armCanvas(degrees, BIG);
    expect(getPixel(canvas, BIG.anchor.x, BIG.anchor.y)).toBe(INK);
    for (const [ox, oy] of NEAR) expect(getPixel(canvas, BIG.anchor.x + ox, BIG.anchor.y + oy)).toBe(MIST);
  });

  it("uses the four tones and nothing else", () => {
    const tones = new Set<number>(renderArm(degrees, BIG).px);
    expect([...tones].sort((a, b) => a - b)).toEqual([INK, SHADE, SAGE, MIST, CLEAR]);
  });

  it.runIf(LIT_POSES.includes(degrees))("keeps the light on the upper left of the tube while the arm turns", () => {
    // The tube is slim (a few pixels across), so compare the whole: brighter tones lie toward the upper left.
    const tube = body.filter((cell) => cell.part === "tube");
    const mean = (pick: (c: Cell) => number) => tube.reduce((sum, c) => sum + pick(c), 0) / tube.length;
    const [tone, upperLeft] = [mean((c) => c.tone), mean((c) => -c.x - c.y)];
    const covariance = tube.reduce((sum, c) => sum + (c.tone - tone) * (-c.x - c.y - upperLeft), 0) / tube.length;
    expect(covariance).toBeGreaterThan(0);
    expect(tube.some((c) => c.tone === MIST) || tube.some((c) => c.tone === SAGE)).toBe(true);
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

  it.each([0, 60])("makes the plate shade with a sage edge where the light grazes it, and the cartridge sage with a mist edge (%f degrees)", (degrees) => {
    const cells = cellsAt(degrees);
    const map = byPixel(cells);
    const open = (x: number, y: number) => !map.has(key(x, y)) || map.get(key(x, y))!.outline;
    for (const [part, body, edgeTone] of [["plate", SHADE, SAGE], ["cartridge", SAGE, MIST]] as const) {
      const found = cells.filter((cell) => cell.part === part);
      expect(found.length, part).toBeGreaterThan(10);
      for (const cell of found) {
        const edge = open(cell.x - 1, cell.y) || open(cell.x, cell.y - 1);
        expect(cell.tone, `${part} ${cell.x},${cell.y}`).toBe(edge ? edgeTone : body);
      }
    }
    for (const [part, expected] of [["guard", SHADE], ["lift", MIST], ["seam", INK], ["hole", INK], ["pivot-cap", MIST], ["cap-rim", SHADE], ["weight-groove", INK], ["needle", MIST]] as const) {
      const found = cells.filter((cell) => cell.part === part);
      expect(found.length, part).toBeGreaterThan(0);
      for (const cell of found) expect(cell.tone, part).toBe(expected);
    }
  });

  it("draws the collar plain: one tone darker than the tube would be at the same offset, with no odd-lattice darkening", () => {
    const canvas = armCanvas(37.5, BIG);
    const collar = cellsAt(37.5).filter((cell) => cell.part === "collar");
    expect(collar.length).toBeGreaterThan(15);
    for (const cell of collar) {
      expect(cell).not.toHaveProperty("knurled");
      expect(getPixel(canvas, BIG.anchor.x + cell.x, BIG.anchor.y + cell.y), `${cell.x},${cell.y}`).toBe(cell.tone);
    }
    // The collar never has a mist pixel (one tone darker than the lightest tone of the tube), and has at least two tones.
    expect(collar.some((cell) => cell.tone === MIST)).toBe(false);
  });
});

/** The unit screen vectors of the arm's +s (along) and +n (across) after turning `degrees`. */
const axesAt = (degrees: number) => ({
  along: [-Math.sin(degrees * RAD), Math.cos(degrees * RAD)] as const,
  across: [Math.cos(degrees * RAD), Math.sin(degrees * RAD)] as const,
});
const dot = (a: readonly number[], b: readonly number[]) => a[0]! * b[0]! + a[1]! * b[1]!;
/** A cell's headshell coordinates (u along the end from the collar, w across it), worked out from its pixel. */
const inHeadAt = (cell: { x: number; y: number }, degrees: number) => {
  const { along, across } = axesAt(degrees);
  const { phi, s0, n0 } = HEADSHELL;
  const [ds, dn] = [dot([cell.x, cell.y], along) - s0, dot([cell.x, cell.y], across) - n0];
  return { u: ds * Math.cos(phi) - dn * Math.sin(phi), w: ds * Math.sin(phi) + dn * Math.cos(phi) };
};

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
      // The middle of the plate (u 9, w 0), in arm coordinates, on screen.
      const [middleS, middleN] = [HEADSHELL.s0 + 9 * Math.cos(phi), HEADSHELL.n0 - 9 * Math.sin(phi)];
      const centre = [middleS * along[0] + middleN * across[0], middleS * along[1] + middleN * across[1]];
      const wire = cellsAt(degrees).filter((cell) => cell.part === "lift");
      expect(wire.length).toBeGreaterThanOrEqual(5);
      for (const cell of wire) expect(dot([cell.x - centre[0]!, cell.y - centre[1]!], outward)).toBeGreaterThan(3.2 - 1.2);
      const spindleSide = dot([spindle.x - centre[0]!, spindle.y - centre[1]!], outward);
      expect(spindleSide).toBeLessThan(0);
    },
  );

  it.each(SEEN)("draws the finger lever slim and short: 5 to 14 body pixels, a lighter core than the plate, at most two 2 x 2 corners (%f degrees)", (degrees) => {
    const cells = cellsAt(degrees);
    const wire = cells.filter((cell) => cell.part === "lift");
    expect(wire.length).toBeGreaterThanOrEqual(5);
    expect(wire.length).toBeLessThanOrEqual(14);
    for (const cell of wire) expect(cell.tone).toBe(MIST);
    const at = byPixel(cells);
    const lever = (x: number, y: number) => at.get(key(x, y))?.part === "lift";
    // A stair step may fill a 2 x 2 corner or two, never a fat block.
    const blocks = wire.filter((cell) => lever(cell.x + 1, cell.y) && lever(cell.x, cell.y + 1) && lever(cell.x + 1, cell.y + 1));
    expect(blocks.length).toBeLessThanOrEqual(2);
    // It is outlined in ink: nearly every lever pixel has an ink pixel beside it.
    const outlined = wire.filter((cell) => NEAR.some(([ox, oy]) => at.get(key(cell.x + ox!, cell.y + oy!))?.tone === INK));
    expect(outlined.length).toBeGreaterThanOrEqual(wire.length - 2);
  });

  it.each(SEEN)("angles the finger lever forward and out on screen, toward the needle, from the plate's outer side (%f degrees)", (degrees) => {
    const cells = cellsAt(degrees);
    const wire = cells.filter((cell) => cell.part === "lift");
    const head = wire.map((cell) => inHeadAt(cell, degrees));
    // The slope of the lever across the axis against along it, by least squares on u.
    const mu = head.reduce((sum, p) => sum + p.u, 0) / head.length;
    const mw = head.reduce((sum, p) => sum + p.w, 0) / head.length;
    const slope = head.reduce((sum, p) => sum + (p.u - mu) * (p.w - mw), 0) / head.reduce((sum, p) => sum + (p.u - mu) ** 2, 0);
    const angle = Math.atan(slope) / RAD;
    expect(angle).toBeGreaterThan(25);
    expect(angle).toBeLessThan(80);
    // Its far end (largest w) is the one nearer the tip.
    const [far, near] = [head.reduce((p, q) => (q.w > p.w ? q : p)), head.reduce((p, q) => (q.w < p.w ? q : p))];
    expect(far.u).toBeGreaterThan(near.u);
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
    expect(-Math.min(...offsets)).toBeGreaterThan(9);
    // The upper left of an arm that points down: the long end is above the pivot.
    if (Math.abs(degrees) < 15) expect(axis[0]! * Math.min(...offsets)).toBeLessThan(0);
  });

  it.each(SEEN)("is not a symmetric cross: the cap is round and stands out from the yoke by its rim (%f degrees)", (degrees) => {
    const cells = cellsAt(degrees);
    const cap = cells.filter((cell) => ["pivot-cap", "cap-rim", "cap-screw"].includes(cell.part));
    expect(cap.length).toBeGreaterThanOrEqual(24);
    for (const cell of cap) expect(Math.hypot(cell.x, cell.y)).toBeLessThanOrEqual(3.0 + Math.SQRT1_2 + 0.01);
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

describe("the headshell end on screen, at every pose (G2 round 2)", () => {
  const poses = armPoses(readLayout());
  const SHOWN = [poses.rest, poses.groove[5]!, poses.groove[0]!, poses.runout, 0, 20, 37.5, 45, 60, 90];
  const { phi } = HEADSHELL;

  /** A cell's headshell coordinates (u along the end from the collar, w across it), worked out from its pixel. */
  const inHead = (cell: Cell, degrees: number) => {
    const { along, across } = axesAt(degrees);
    const [s, n] = [dot([cell.x, cell.y], along), dot([cell.x, cell.y], across)];
    const [ds, dn] = [s - HEADSHELL.s0, n - HEADSHELL.n0];
    return { u: ds * Math.cos(phi) - dn * Math.sin(phi), w: ds * Math.sin(phi) + dn * Math.cos(phi) };
  };
  const partCells = (degrees: number, part: string) => cellsAt(degrees).filter((cell) => cell.part === part);

  it.each(SHOWN)("is as long as the design says: the needle tip is 99.3 +- 0.5 px from the pivot (%f degrees)", (degrees) => {
    const tip = partCells(degrees, "needle")
      .map((cell) => Math.hypot(cell.x, cell.y))
      .reduce((a, b) => Math.max(a, b));
    // The pixel is the rounding of the true tip, so it lies within a pixel of 100.2.
    expect(Math.abs(Math.hypot(STYLUS.s, STYLUS.n) - 99.3)).toBeLessThan(0.5);
    expect(Math.abs(tip - Math.hypot(STYLUS.s, STYLUS.n))).toBeLessThan(1);
  });

  it.each(SHOWN)("lays the sections out in order along the end, each in its own range of u (%f degrees)", (degrees) => {
    const ranges = [["neck", 0, 2], ["plate", 2, 15], ["seam", 15, 16], ["cartridge", 16, 19], ["seam", 19, 20], ["guard", 20, 21.5], ["needle", 21.3, 23.8]] as const;
    let before = -Infinity;
    for (const [part, from, to] of ranges) {
      const us = partCells(degrees, part)
        .map((cell) => inHead(cell, degrees).u)
        .filter((u) => part !== "seam" || (u >= from - 0.8 && u <= to + 0.8));
      expect(us.length, part).toBeGreaterThan(0);
      expect(Math.min(...us), part).toBeGreaterThanOrEqual(from - 0.8);
      expect(Math.max(...us), part).toBeLessThanOrEqual(to + 0.8);
      const mean = us.reduce((a, b) => a + b, 0) / us.length;
      expect(mean, part).toBeGreaterThan(before);
      before = mean;
    }
  });

  it.each(SHOWN)("gives neighbouring sections different tones: a shade plate, a lighter sage cartridge, a shade guard, a lighter neck, a mist needle (%f degrees)", (degrees) => {
    const dominant = (part: string) => {
      const counts = new Map<number, number>();
      for (const cell of partCells(degrees, part)) counts.set(cell.tone, (counts.get(cell.tone) ?? 0) + 1);
      return [...counts.entries()].sort((a, b) => b[1] - a[1])[0]![0];
    };
    expect(dominant("plate")).toBe(SHADE);
    expect(dominant("cartridge")).toBe(SAGE);
    expect(dominant("cartridge")).toBeGreaterThan(dominant("plate"));
    expect(dominant("guard")).toBe(SHADE);
    expect(dominant("neck")).not.toBe(SHADE);
    expect(dominant("needle")).toBe(MIST);
    // The plate keeps a lit sage edge and the cartridge a lit mist edge.
    expect(partCells(degrees, "plate").some((cell) => cell.tone === SAGE)).toBe(true);
    expect(partCells(degrees, "cartridge").some((cell) => cell.tone === MIST)).toBe(true);
  });

  it.each(SHOWN)("separates the sections with a 1 px ink seam: the plate never touches the cartridge, nor the cartridge the guard (%f degrees)", (degrees) => {
    const at = byPixel(cellsAt(degrees));
    for (const [a, b] of [["plate", "cartridge"], ["cartridge", "guard"]] as const) {
      for (const cell of partCells(degrees, a)) {
        for (const [ox, oy] of NEAR) expect(at.get(key(cell.x + ox!, cell.y + oy!))?.part, `${a} ${cell.x},${cell.y}`).not.toBe(b);
      }
    }
    const seams = partCells(degrees, "seam");
    expect(seams.length).toBeGreaterThanOrEqual(8);
    for (const cell of seams) expect(cell.tone).toBe(INK);
    // Both seams lie inside the arm, between the sections.
    expect(seams.some((cell) => NEAR.some(([ox, oy]) => at.get(key(cell.x + ox!, cell.y + oy!))?.part === "plate"))).toBe(true);
    expect(seams.some((cell) => NEAR.some(([ox, oy]) => at.get(key(cell.x + ox!, cell.y + oy!))?.part === "guard"))).toBe(true);
  });

  it.each(SHOWN)("makes the sections narrower toward the tip: plate > cartridge > guard > needle, about 6.4, 4.2, 2.2 and 1 px (%f degrees)", (degrees) => {
    // The plate is counted with its holes: they are drilled in it.
    const width = (parts: string[], length: number) => parts.reduce((sum, part) => sum + partCells(degrees, part).length, 0) / length;
    const [plate, cartridge, guard] = [width(["plate", "hole"], 13), width(["cartridge"], 3), width(["guard"], 1.5)];
    expect(plate).toBeGreaterThan(cartridge + 1);
    expect(cartridge).toBeGreaterThan(guard + 0.5);
    expect(Math.abs(plate - 6.4)).toBeLessThan(1);
    expect(Math.abs(cartridge - 4.2)).toBeLessThan(1.2);
    expect(Math.abs(guard - 2.2)).toBeLessThan(1.6);
    expect(partCells(degrees, "needle").length).toBeLessThanOrEqual(2);
  });

  it.each(SHOWN)("drills three small ink holes along the plate's axis, each wholly inside the plate (%f degrees)", (degrees) => {
    const holes = partCells(degrees, "hole");
    expect(holes.length).toBeGreaterThanOrEqual(3);
    expect(holes.length).toBeLessThanOrEqual(9);
    for (const cell of holes) expect(cell.tone).toBe(INK);
    // Group the hole pixels into 4-connected holes.
    const left = new Map(holes.map((cell) => [key(cell.x, cell.y), cell]));
    const groups: Cell[][] = [];
    while (left.size > 0) {
      const [first] = left.keys();
      const group: Cell[] = [];
      const queue = [left.get(first!)!];
      left.delete(first!);
      while (queue.length > 0) {
        const cell = queue.pop()!;
        group.push(cell);
        for (const [ox, oy] of NEAR) {
          const next = key(cell.x + ox, cell.y + oy);
          if (left.has(next)) {
            queue.push(left.get(next)!);
            left.delete(next);
          }
        }
      }
      groups.push(group);
    }
    expect(groups).toHaveLength(3);
    for (const group of groups) expect(group.length).toBeLessThanOrEqual(3);
    // At u 5, 8 and 11 on the axis, in this order along the plate.
    const us = groups
      .map((group) => group.reduce((sum, cell) => sum + inHead(cell, degrees).u, 0) / group.length)
      .sort((a, b) => a - b);
    [5, 8, 11].forEach((u, i) => expect(Math.abs(us[i]! - u), `hole ${i}`).toBeLessThan(0.8));
    // Each is surrounded by the plate (or its own pixels): no hole touches the outline or another section.
    const at = byPixel(cellsAt(degrees));
    for (const cell of holes) {
      for (const [ox, oy] of NEAR) expect(["plate", "hole"], `${cell.x},${cell.y}`).toContain(at.get(key(cell.x + ox, cell.y + oy))?.part);
    }
  });

  it.each([...SHOWN, -9, 135, 180, 12.5, 77.7])("draws the needle as exactly 2 mist pixels, one wide, ending at the rounded tip (%f degrees)", (degrees) => {
    const needle = partCells(degrees, "needle");
    expect(needle).toHaveLength(2);
    for (const cell of needle) expect(cell.tone).toBe(MIST);
    const [a, b] = needle as [Cell, Cell];
    // 4-connected, so a domino: never a 2 x 2 block.
    expect(Math.abs(a.x - b.x) + Math.abs(a.y - b.y)).toBe(1);
    // The tip is the pixel the stylus rounds to.
    const { along, across } = axesAt(degrees);
    const tip = [Math.round(dot([STYLUS.s, STYLUS.n], [along[0], across[0]])), Math.round(dot([STYLUS.s, STYLUS.n], [along[1], across[1]]))];
    expect(needle.some((cell) => cell.x === tip[0] && cell.y === tip[1])).toBe(true);
    // One pixel wide: apart from the other needle pixel, the tip has only outline around it.
    const at = byPixel(cellsAt(degrees));
    const tipCell = needle.find((cell) => cell.x === tip[0] && cell.y === tip[1])!;
    const solid = NEAR.map(([ox, oy]) => at.get(key(tipCell.x + ox, tipCell.y + oy))).filter((cell) => cell && !cell.outline);
    expect(solid.map((cell) => cell!.part)).toEqual(["needle"]);
  });

  it.each(SHOWN)("keeps the needle in the finished frame: two mist pixels survive half-tone and orphan closing (%f degrees)", (degrees) => {
    const frame = BIG;
    const canvas = renderArm(degrees, frame);
    for (const cell of partCells(degrees, "needle")) expect(getPixel(canvas, frame.anchor.x + cell.x, frame.anchor.y + cell.y)).toBe(MIST);
  });
});

describe("armCanvas and renderArm", () => {
  it("place the arm by the anchor and refuse a frame that cuts it", () => {
    const canvas = armCanvas(0, BIG);
    expect([canvas.width, canvas.height]).toEqual([260, 260]);
    expect(getPixel(canvas, 0, 0)).toBe(CLEAR);
    expect(() => armCanvas(0, { w: 40, h: 40, anchor: { x: 20, y: 20 } })).toThrow(/does not hold/);
  });

  it("run the half-tone pass on the counterweight alone, then close the orphans it leaves", () => {
    const raw = armCanvas(37.5, BIG);
    const weight = new Set(
      cellsAt(37.5)
        .filter((cell) => cell.part === "counterweight")
        .map((cell) => (BIG.anchor.y + cell.y) * BIG.w + BIG.anchor.x + cell.x),
    );
    const halftoned = halftoneCanvas(raw, { only: weight });
    const done = renderArm(37.5, BIG);
    const changed = Array.from<number>(raw.px).flatMap((tone, i) => (tone !== halftoned.px[i] ? [i] : []));
    expect(changed.length).toBeGreaterThan(2);
    // Every pixel the half-tone pass changed is on the counterweight, and is now the checker: sage where (x + y) is even, shade where it is odd.
    for (const i of changed) {
      expect(weight.has(i)).toBe(true);
      expect(halftoned.px[i]).toBe(((i % 260) + Math.floor(i / 260)) % 2 === 0 ? SAGE : SHADE);
    }
    // Closing orphans touches only a few of the remaining pixels.
    const closed = Array.from<number>(halftoned.px).filter((tone, i) => tone !== done.px[i]);
    expect(closed.length).toBeGreaterThan(0);
    expect(closed.length).toBeLessThan(40);
  });

  it("are byte for byte the same every time (pinned SHA-256)", () => {
    const image = (degrees: number) => toImage(renderArm(degrees, BIG), palette);
    expect(pixelHash(image(37.5))).toBe(pixelHash(image(37.5)));
    expect(pixelHash(image(37.5))).not.toBe(pixelHash(image(38)));
    expect(pixelHash(image(37.5))).toBe("ac3812b8cbaa75a4bb5d0fccd46fe5401da6ceca4747cd25b7a44cc37a8f1391");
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
      .filter((cell) => ["neck", "plate", "hole", "lift", "seam", "cartridge", "guard", "needle"].includes(cell.part))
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

  it("has 33 grooves, one per ring radius from the lead-in at 58 px to the last groove at 26 px, then the runout at 22 px", () => {
    expect(poses.groove).toHaveLength(33);
    // Pose i has its stylus on radius 58 - 32 i / 32 = 58 - i, within the tolerance of the old re-measure.
    poses.groove.forEach((degrees: number, i: number) => expect(Math.abs(radiusAt(degrees) - (58 - (32 * i) / 32))).toBeLessThan(0.5));
    expect(Math.abs(radiusAt(poses.runout) - 22)).toBeLessThan(0.5);
    expect(layout.layers.label.w / 2 + RUNOUT_CLEARANCE).toBe(22);
    expect([...poses.groove]).toEqual([...poses.groove].sort((a, b) => a - b));
    expect(poses.runout).toBeGreaterThan(poses.groove[32]!);
  });

  it("puts the stylus on its ring: every groove pose is within 0.5 px of a whole radius, and no two share a ring", () => {
    const rings = poses.groove.map((degrees: number) => Math.round(radiusAt(degrees)));
    expect(rings).toEqual(Array.from({ length: 33 }, (_, i) => 58 - i));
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

  it("orders the poses grooves 0-32, the runout (33), the rest (34), then the swing (35 on) from the rest toward the record", () => {
    expect(poses.all).toEqual([...poses.groove, poses.runout, poses.rest, ...poses.swing]);
    expect(poses.all).toHaveLength(35 + poses.swing.length);
    expect(poses.all.indexOf(poses.runout)).toBe(33);
    expect(poses.all.indexOf(poses.rest)).toBe(34);
    expect(poses.swing).toHaveLength(3);
    expect(new Set(poses.all).size).toBe(poses.all.length);
    expect(poses.swing).toEqual([...poses.swing].sort((a: number, b: number) => a - b));
  });

  it("is pinned, so that a change to the geometry or the layout is deliberate", () => {
    expect(poses.groove).toEqual([
      12.97, 13.56, 14.16, 14.75, 15.34, 15.92, 16.51, 17.1, 17.69, 18.27, 18.86, 19.44, 20.03, 20.61, 21.2, 21.78, 22.36, 22.94, 23.52, 24.1, 24.68, 25.26,
      25.84, 26.42, 27, 27.58, 28.15, 28.73, 29.31, 29.89, 30.46, 31.04, 31.62,
    ]);
    expect([poses.runout, poses.rest]).toEqual([33.93, -5]);
    expect(poses.swing).toEqual([-0.51, 3.98, 8.48]);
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
    expect(frame).toEqual({ w: 94, h: 121, anchor: { x: 77, y: 22 } });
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
  it("are 33 radii, one per ring of the rings sheet: whole steps of 1 from the lead-in at 58 to the last groove at 26", () => {
    const radii = grooveRadii();
    expect(GROOVE_COUNT).toBe(33);
    expect(radii).toHaveLength(33);
    expect(radii[0]).toBe(58);
    expect(radii.at(-1)).toBe(26);
    const steps = radii.slice(1).map((radius, i) => radii[i]! - radius);
    for (const step of steps) expect(step).toBe(1);
    expect(radii).toEqual(Array.from({ length: 33 }, (_, i) => 58 - i));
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

// ---------------------------------------------------------------------------
// 5.68d (R2-D12): the lifted arm. The headshell end rises 1 px toward the light
// (up and to the left) with the pivot fixed, redrawn from the geometry. The
// prototype (`70-needle-arm.gif`, panel A3) cut the arm sprite at 55% of its
// length and shifted the far part, which left a step and a broken outline in
// the tube (`70-zoom-cut.png`); `cutAndShift` below is that shortcut, kept as a
// helper so that the tests are proven to catch it.

const GROOVES: number[] = armPoses(layout).groove;
const liftedAt = (degrees: number) => armCells(degrees, 1) as Cell[];
const HEAD_PARTS = ["neck", "plate", "hole", "lift", "seam", "cartridge", "guard", "needle"];
const BASE_PARTS = ["cap-screw", "pivot-cap", "cap-rim", "yoke", "stem", "counterweight", "weight-groove"];
const inkOf = (cell: Cell) => `${cell.x},${cell.y},${cell.tone},${cell.part}`;
const bodyOf = (cells: Cell[]) => cells.filter((cell) => !cell.outline);

/** The number of 8-connected pieces that the cells (body and outline) make. */
function pieces(cells: Cell[]) {
  const left = new Set(cells.map((cell) => key(cell.x, cell.y)));
  let count = 0;
  for (const start of [...left]) {
    if (!left.has(start)) continue;
    count++;
    const todo = [start];
    left.delete(start);
    while (todo.length > 0) {
      const [x, y] = todo.pop()!.split(",").map(Number) as [number, number];
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const next = key(x + dx, y + dy);
          if (left.delete(next)) todo.push(next);
        }
      }
    }
  }
  return count;
}

/**
 * What is wrong with the outline of an arm given as cells: nothing (an empty
 * list) when it is one closed 1 px ink outline, every empty pixel 4-adjacent
 * to the body is outline, no pixel holds two cells, no outline pixel is
 * stray or isolated, and the arm is `parts` pieces (as many as the seated one).
 */
function outlineProblems(cells: Cell[], parts: number) {
  const problems: string[] = [];
  const at = new Map<string, Cell>();
  for (const cell of cells) {
    if (at.has(key(cell.x, cell.y))) problems.push(`two cells at ${cell.x},${cell.y}`);
    at.set(key(cell.x, cell.y), cell);
  }
  const isBody = (x: number, y: number) => {
    const cell = at.get(key(x, y));
    return cell !== undefined && !cell.outline;
  };
  const isOutline = (x: number, y: number) => at.get(key(x, y))?.outline === true;
  for (const cell of at.values()) {
    if (cell.outline) {
      if (cell.tone !== INK) problems.push(`outline pixel ${cell.x},${cell.y} is not ink`);
      if (!NEAR.some(([ox, oy]) => isBody(cell.x + ox, cell.y + oy))) problems.push(`stray outline pixel ${cell.x},${cell.y}`);
      const around = [-1, 0, 1].flatMap((dy) => [-1, 0, 1].map((dx) => [dx, dy] as const)).filter(([dx, dy]) => dx !== 0 || dy !== 0);
      if (!around.some(([dx, dy]) => isOutline(cell.x + dx, cell.y + dy))) problems.push(`isolated outline pixel ${cell.x},${cell.y}`);
    } else {
      for (const [ox, oy] of NEAR) if (!at.has(key(cell.x + ox, cell.y + oy))) problems.push(`open edge at ${cell.x + ox},${cell.y + oy}`);
    }
  }
  if (pieces([...at.values()]) !== parts) problems.push(`${pieces([...at.values()])} pieces, not ${parts}`);
  return problems;
}

/** The prototype's shortcut: the cells farther than 55% of the arm's length from the pivot move by (-1, -1), over whatever lies there. */
function cutAndShift(cells: Cell[]) {
  const far = Math.max(...cells.map((cell) => Math.hypot(cell.x, cell.y)));
  const out = new Map<string, Cell>();
  for (const cell of cells) if (Math.hypot(cell.x, cell.y) <= 0.55 * far) out.set(key(cell.x, cell.y), cell);
  for (const cell of cells) {
    if (Math.hypot(cell.x, cell.y) > 0.55 * far) out.set(key(cell.x - 1, cell.y - 1), { ...cell, x: cell.x - 1, y: cell.y - 1 });
  }
  return [...out.values()];
}

/** The windows the tube test looks through: one every 4 px of s from 16 to 64, each a raised cosine 12 px either side, so no cell enters or leaves all at once. */
const WINDOWS = { half: 12, centres: Array.from({ length: 13 }, (_, i) => 16 + 4 * i) };

/**
 * How far the tube of `cells` sits from the seated tube, window by window
 * along its length, across the tube: the weighted mean position of its body
 * cells minus the seated ones, projected on the arm's across axis. It grows
 * smoothly where the lift grows with s, and jumps where the lift is cut.
 */
function tubeDrift(cells: Cell[], seated: Cell[], degrees: number) {
  const { along, across } = axesAt(degrees);
  const mean = (all: Cell[], centre: number) => {
    let [weight, x, y] = [0, 0, 0];
    for (const cell of bodyOf(all)) {
      const reach = Math.abs(dot([cell.x, cell.y], along) - centre) / WINDOWS.half;
      if (cell.part !== "tube" || reach >= 1) continue;
      const w = 0.5 + 0.5 * Math.cos(Math.PI * reach);
      [weight, x, y] = [weight + w, x + w * cell.x, y + w * cell.y];
    }
    return [x / weight, y / weight] as const;
  };
  return WINDOWS.centres.map((centre) => {
    const [a, b] = [mean(cells, centre), mean(seated, centre)];
    return dot([a[0] - b[0], a[1] - b[1]], across);
  });
}
/** The most that a series strays from its best straight line (least squares). */
function lineMisfit(values: number[]) {
  const [n, mid] = [values.length, (values.length - 1) / 2];
  const mean = values.reduce((sum, v) => sum + v, 0) / n;
  const slope = values.reduce((sum, v, i) => sum + (i - mid) * (v - mean), 0) / values.reduce((sum, _v, i) => sum + (i - mid) ** 2, 0);
  return Math.max(...values.map((v, i) => Math.abs(v - (mean + slope * (i - mid)))));
}
/** The most the tube's offset may stray from a straight line along it: a smooth lift stays within 0.22 px of it at every groove pose, the prototype's cut leaves 0.46 px or more. */
const MISFIT_LIMIT = 0.33;

describe("the lift parameter of the tonearm geometry (5.68d, R2-D12)", () => {
  // Pin, green from the start: today's cells are the seated ones, and lift 0 must keep being them.
  it("lift 0 is the seated arm, cell for cell, at every pose", () => {
    const frame = poseFrame(layout);
    for (const degrees of armPoses(layout).all) {
      expect(armCells(degrees, 0)).toEqual(armCells(degrees));
      expect(renderArm(degrees, frame, 0).px).toEqual(renderArm(degrees, frame).px);
    }
  });

  it("takes 0 (seated) or 1 (lifted) and nothing in between: the needle is two whole pixels", () => {
    for (const bad of [0.5, -1, 2, Number.NaN]) expect(() => armCells(20, bad as 0), String(bad)).toThrow(RangeError);
  });

  it("does not mix the two in its cache: asking for the lifted arm leaves the seated one as it was", () => {
    const seated = structuredClone(armCells(16.5, 0));
    const lifted = structuredClone(armCells(16.5, 1));
    expect(lifted).not.toEqual(seated);
    expect(armCells(16.5, 0)).toEqual(seated);
    expect(armCells(16.5, 1)).toEqual(lifted);
  });

  it("is the same list every time, at every groove pose", () => {
    for (const degrees of GROOVES) expect(liftedAt(degrees)).toEqual(structuredClone(liftedAt(degrees)));
  });

  it("differs from the seated arm at every groove pose", () => {
    for (const degrees of GROOVES) {
      expect(liftedAt(degrees).map(inkOf).sort(), `${degrees}`).not.toEqual(cellsAt(degrees).map(inkOf).sort());
    }
  });
});

describe("liftOffset (5.68d, R2-D12)", () => {
  /** The smallest s of the headshell's parts, scanned from `sample` itself (a fine grid, a little inside the true back corner). */
  const backOfHeadshell = (() => {
    let back = Infinity;
    for (let s = 70; s <= 105; s += 0.02) {
      for (let n = -45; n <= 15; n += 0.1) {
        const material = sample(s, n);
        if (material && HEAD_PARTS.includes(material.part)) back = Math.min(back, s);
      }
    }
    return back;
  })();

  it("is 0 over the pivot, the yoke, the stem and the counterweight (s <= 0), and over the cap and the yoke's front (to s = 5)", () => {
    for (const s of [-30, -21, -8, -3, 0, 1, 3.4, 5]) expect(liftOffset(s), `${s}`).toBe(0);
  });

  it("grows linearly with s along the tube", () => {
    const [a, b, c, d] = [20, 30, 40, 50].map(liftOffset) as [number, number, number, number];
    expect(a).toBeGreaterThan(0);
    expect(d).toBeLessThan(1);
    expect(b - a).toBeCloseTo(c - b, 12);
    expect(c - b).toBeCloseTo(d - c, 12);
    for (let s = -30; s < 110; s += 0.5) {
      expect(liftOffset(s + 0.5)).toBeGreaterThanOrEqual(liftOffset(s));
      expect(liftOffset(s)).toBeGreaterThanOrEqual(0);
      expect(liftOffset(s)).toBeLessThanOrEqual(1);
    }
  });

  it("is exactly 1 from the back of the headshell to the needle, and the tube's ramp ends just before it", () => {
    expect(backOfHeadshell).toBeLessThanOrEqual(COLLAR[1]);
    for (let s = backOfHeadshell; s <= 105; s += 0.25) expect(liftOffset(s), `${s}`).toBe(1);
    expect(liftOffset(STYLUS.s)).toBe(1);
    expect(liftOffset(backOfHeadshell - 1)).toBeLessThan(1);
  });
});

describe.each(GROOVES.map((degrees, k) => [k, degrees] as const))("the lifted arm at groove pose %i (5.68d, R2-D12)", (_k, degrees) => {
  const [seated, lifted] = [cellsAt(degrees), liftedAt(degrees)];
  const liftedAtPixel = byPixel(lifted);

  it("keeps the pivot and the base: every cell of the pivot cap, the yoke, the stem and the counterweight has the same position, tone and part", () => {
    const base = (cells: Cell[]) => bodyOf(cells).filter((cell) => BASE_PARTS.includes(cell.part)).map(inkOf).sort();
    expect(base(lifted)).toEqual(base(seated));
    expect(base(seated).length).toBeGreaterThan(200);
  });

  it("keeps every outline cell on the pivot side of the tube: the cells at s <= 0 are the seated ones", () => {
    const { along } = axesAt(degrees);
    const back = (cells: Cell[]) => cells.filter((cell) => dot([cell.x, cell.y], along) <= 0).map(inkOf).sort();
    expect(back(lifted)).toEqual(back(seated));
  });

  it("offsets the headshell by exactly (-1, -1): every cell of the neck, plate, holes, seams, cartridge, guard, finger lift and needle is the seated cell moved up and to the left", () => {
    const head = (cells: Cell[]) => bodyOf(cells).filter((cell) => HEAD_PARTS.includes(cell.part));
    expect(head(lifted).length).toBe(head(seated).length);
    for (const cell of head(seated)) {
      expect(liftedAtPixel.get(key(cell.x - 1, cell.y - 1)), `${cell.part} ${cell.x},${cell.y}`).toMatchObject({ tone: cell.tone, part: cell.part });
    }
  });

  it("keeps the needle two pixels, 1 px wide: a domino of two 4-adjacent pixels that ends 1 px up and left of the seated one", () => {
    const needle = bodyOf(lifted).filter((cell) => cell.part === "needle");
    expect(needle).toHaveLength(2);
    expect(Math.abs(needle[0]!.x - needle[1]!.x) + Math.abs(needle[0]!.y - needle[1]!.y)).toBe(1);
    const was = bodyOf(seated).filter((cell) => cell.part === "needle");
    expect(needle.map((cell) => key(cell.x, cell.y)).sort()).toEqual(was.map((cell) => key(cell.x - 1, cell.y - 1)).sort());
  });

  it("moves no tube or collar pixel by more than 1 px: every one has a seated tube or collar cell within one pixel, and the other way round", () => {
    // The tube and the collar are one length of arm: a pixel at their joint may be either part on each side of the lift.
    const stem = (cells: Cell[]) => bodyOf(cells).filter((cell) => cell.part === "tube" || cell.part === "collar");
    const [a, b] = [stem(lifted), stem(seated)];
    const within = (from: Cell[], to: Cell[]) => from.every((cell) => to.some((other) => Math.abs(other.x - cell.x) <= 1 && Math.abs(other.y - cell.y) <= 1));
    expect(within(a, b), "lifted against seated").toBe(true);
    expect(within(b, a), "seated against lifted").toBe(true);
  });

  it("has one continuous 1 px ink outline: the seated arm's rule, on the lifted shape", () => {
    expect(outlineProblems(seated, pieces(seated))).toEqual([]);
    expect(outlineProblems(lifted, pieces(seated))).toEqual([]);
  });

  it("has a tube with no step: its offset from the seated tube grows smoothly, it never jumps at one point", () => {
    const drift = tubeDrift(lifted, seated, degrees);
    expect(Math.abs(drift[0]!)).toBeLessThan(0.35);
    expect(Math.abs(drift.at(-1)!)).toBeGreaterThan(0.6);
    expect(lineMisfit(drift)).toBeLessThan(MISFIT_LIMIT);
  });

  it("is turned into a frame with the four tones, none of them an orphan, and the pose frame holds it", () => {
    const frame = poseFrame(layout);
    const canvas = renderArm(degrees, frame, 1);
    expect([...new Set<number>(canvas.px)].sort((a, b) => a - b)).toEqual([INK, SHADE, SAGE, MIST, CLEAR]);
    for (const tone of [SHADE, SAGE, MIST]) expect(findOrphans(canvas, tone), `tone ${tone}`).toEqual([]);
    // The pose frame is the seated one: lifting the arm does not make the frame grow.
    expect(frame).toEqual({ w: 94, h: 121, anchor: { x: 77, y: 22 } });
    for (const cell of lifted) {
      const [x, y] = [frame.anchor.x + cell.x, frame.anchor.y + cell.y];
      expect(x >= 0 && y >= 0 && x < frame.w && y < frame.h, `${x},${y}`).toBe(true);
    }
  });
});

describe("the prototype's cut-and-shift is caught (5.68d, R2-D12; 70-zoom-cut.png)", () => {
  // The helper builds A3 of `70-needle-arm.gif` from the seated cells; the tests of the lifted arm must reject it.
  it.each(GROOVES.map((degrees, k) => [k, degrees] as const))("fails the outline rule and the tube test at groove pose %i", (_k, degrees) => {
    const [seated, cut] = [cellsAt(degrees), cutAndShift(cellsAt(degrees))];
    expect(outlineProblems(cut, pieces(seated)).length).toBeGreaterThan(0);
    expect(lineMisfit(tubeDrift(cut, seated, degrees))).toBeGreaterThanOrEqual(MISFIT_LIMIT);
  });

  it("leaves the tube before the cut where it was and moves the tube after it by a whole pixel's worth", () => {
    const [seated, cut] = [cellsAt(20), cutAndShift(cellsAt(20))];
    const drift = tubeDrift(cut, seated, 20);
    expect(Math.abs(drift[0]!)).toBeLessThan(0.05);
    expect(Math.abs(drift.at(-1)!)).toBeGreaterThan(1);
  });
});
