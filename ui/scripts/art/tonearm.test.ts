// @vitest-environment node
import { describe, expect, it } from "vitest";

import { readLayout } from "./layout.mjs";
import { findViolations, loadPalette } from "./palette.mjs";
import { pixelHash } from "./png.mjs";
import {
  ANCHOR_PIXEL,
  GROOVE_COUNT,
  MASTER,
  RUNOUT_CLEARANCE,
  angleForRadius,
  armAngles,
  armDownAngles,
  armGeometry,
  armUpAngles,
  grooveRadii,
  readMaster,
} from "./tonearm.mjs";

const layout = readLayout();
const palette = loadPalette();
const geometry = armGeometry(layout);

type Point = { x: number; y: number };

/** The stylus after turning the arm `degrees` clockwise on screen, worked out here from the rotation matrix. */
function stylusAt({ pivot, stylus }: { pivot: Point; stylus: Point }, degrees: number): Point {
  const [sin, cos] = [Math.sin((degrees * Math.PI) / 180), Math.cos((degrees * Math.PI) / 180)];
  const [dx, dy] = [stylus.x - pivot.x, stylus.y - pivot.y];
  return { x: pivot.x + cos * dx - sin * dy, y: pivot.y + sin * dx + cos * dy };
}

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

describe("the master", () => {
  it("is 31 x 125 with the pivot between columns 15 and 16 on row 23 and the stylus under the headshell", () => {
    expect(MASTER).toEqual({
      width: 31,
      height: 125,
      pivot: { x: 15.5, y: 23 },
      stylus: { x: 11, y: 118 },
    });
  });

  it("puts master pixel (16, 23) on the armPivot anchor, half a pixel from the master's own pivot", () => {
    expect(ANCHOR_PIXEL).toEqual({ x: 16, y: 23 });
    expect(geometry.pivot).toEqual({
      x: layout.anchors.armPivot.x + MASTER.pivot.x - ANCHOR_PIXEL.x,
      y: layout.anchors.armPivot.y + MASTER.pivot.y - ANCHOR_PIXEL.y,
    });
    expect(geometry.spindle).toEqual(layout.anchors.spindle);
  });

  it("has a pivot to stylus length of about 96 pixels", () => {
    expect(distance(geometry.pivot, geometry.stylus)).toBeCloseTo(95.1, 1);
  });
});

describe("angleForRadius", () => {
  it("solves the right triangle 3-4-5 (arm 4, spindle 5 away along the left, record radius 3)", () => {
    const flat = { pivot: { x: 0, y: 0 }, spindle: { x: -5, y: 0 }, stylus: { x: 0, y: 4 } };
    // The spindle lies at 90 degrees clockwise from straight down; the stylus is where the angle at the pivot is acos(4 / 5).
    expect(angleForRadius(flat, 3)).toBeCloseTo(90 - (Math.acos(0.8) * 180) / Math.PI, 9);
    expect(angleForRadius(flat, 3)).toBeCloseTo(53.130102354, 6);
  });

  it("allows for a stylus that is not on the arm's axis", () => {
    const off = { pivot: { x: 0, y: 0 }, spindle: { x: -5, y: 0 }, stylus: { x: -2, y: 3 } };
    const angle = angleForRadius(off, 3);
    expect(distance(stylusAt(off, angle), off.spindle)).toBeCloseTo(3, 9);
    // The same radius from a stylus on the axis needs a different angle.
    expect(angle).not.toBeCloseTo(angleForRadius({ ...off, stylus: { x: 0, y: Math.hypot(2, 3) } }, 3), 1);
  });

  it.each([22, 26, 40, 58])("puts the stylus %d px from the spindle on the real layout", (radius) => {
    const angle = angleForRadius(geometry, radius);
    expect(distance(stylusAt(geometry, angle), geometry.spindle)).toBeCloseTo(radius, 9);
  });

  it("takes the first crossing, the one the arm reaches coming from its rest", () => {
    const clockwiseFromDown = (dx: number, dy: number) => (Math.atan2(-dx, dy) * 180) / Math.PI;
    const toSpindle = clockwiseFromDown(geometry.spindle.x - geometry.pivot.x, geometry.spindle.y - geometry.pivot.y);
    const restAngle = clockwiseFromDown(geometry.stylus.x - geometry.pivot.x, geometry.stylus.y - geometry.pivot.y);
    const [outer, inner] = [angleForRadius(geometry, 58), angleForRadius(geometry, 26)];
    expect(outer).toBeGreaterThan(0);
    expect(inner).toBeGreaterThan(outer);
    // The stylus has not yet crossed the line from the pivot to the spindle, so the swing has not turned back.
    expect(restAngle + inner).toBeLessThan(toSpindle);
    expect(restAngle + outer).toBeLessThan(restAngle + inner);
  });

  it("refuses a radius the arm cannot reach", () => {
    expect(() => angleForRadius(geometry, 400)).toThrow(/cannot reach/);
    expect(() => angleForRadius(geometry, 1)).toThrow(/cannot reach/);
  });
});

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

describe("the arm angles", () => {
  const angles = armAngles(layout);

  it("are 12 groove angles that swing toward the label, then the runout, then the rest at 0 degrees", () => {
    expect(angles.groove).toHaveLength(12);
    expect([...angles.groove]).toEqual([...angles.groove].sort((a, b) => a - b));
    expect(new Set(angles.groove).size).toBe(12);
    expect(angles.runout).toBeGreaterThan(angles.groove.at(-1)!);
    expect(angles.rest).toBe(0);
    expect(angles.groove[0]).toBeGreaterThan(angles.rest);
  });

  it("put the stylus on the lead-in, the last groove and the runout of the real layout (to a hundredth of a degree)", () => {
    const radiusAt = (degrees: number) => distance(stylusAt(geometry, degrees), geometry.spindle);
    const radii = grooveRadii();
    angles.groove.forEach((degrees, i) => expect(radiusAt(degrees)).toBeCloseTo(radii[i]!, 1));
    const label = layout.layers.label.w / 2;
    expect(RUNOUT_CLEARANCE).toBe(2.5);
    expect(radiusAt(angles.runout)).toBeCloseTo(label + RUNOUT_CLEARANCE, 1);
  });

  it("keep the record to the left and below the pivot: the stylus is left of the rest position on every groove", () => {
    const rest = stylusAt(geometry, angles.rest);
    for (const degrees of [...angles.groove, angles.runout]) {
      const at = stylusAt(geometry, degrees);
      expect(at.x).toBeLessThan(rest.x);
      expect(at.x).toBeLessThan(layout.layers.record.x + layout.layers.record.w);
    }
    // The rest is off the record, on the arm side of the platter.
    expect(rest.x).toBeGreaterThan(layout.layers.record.x + layout.layers.record.w);
  });

  it("are rounded to a hundredth of a degree", () => {
    for (const degrees of [...angles.groove, angles.runout]) {
      expect(Math.round(degrees * 100) / 100).toBe(degrees);
    }
  });

  it("are pinned, so that a change to the layout or the master is deliberate", () => {
    expect(angles).toEqual({
      groove: [25.46, 27.23, 29, 30.77, 32.53, 34.29, 36.04, 37.79, 39.55, 41.3, 43.06, 44.83],
      runout: 47.29,
      rest: 0,
    });
  });

  it("give arm-down 13 angles (the grooves, then the runout) and arm-up 14 (the same, then the rest)", () => {
    expect(armDownAngles(layout)).toEqual([...angles.groove, angles.runout]);
    expect(armUpAngles(layout)).toEqual([...angles.groove, angles.runout, angles.rest]);
    expect(armDownAngles(layout)).toHaveLength(13);
    expect(armUpAngles(layout)).toHaveLength(14);
    expect(new Set(armUpAngles(layout)).size).toBe(14);
  });
});

describe("the master files", () => {
  // The pixels the maintainer approved as the master; changing one is a deliberate act.
  const PINNED = {
    "arm-master": { width: 31, height: 125, hash: "238cd8735d64b4b7f8e96ca601df58ef07a3a359a47959833e6532d1ff197d5a" },
    "target-light-off": { width: 8, height: 12, hash: "50398256b9735d25691feffccdf4dfc478d1f15c7a82177d33a54f26226c2c6c" },
    "target-light-on": { width: 8, height: 12, hash: "ab9366ba6fc6b6af38c2bed7e9ef08a4f950c9293395e3f8cb5596b0e8e0de31" },
  };

  it.each(Object.entries(PINNED))("%s is the approved size, in the palette, with its pinned pixels", (name, { width, height, hash }) => {
    const image = readMaster(name);
    expect([image.width, image.height]).toEqual([width, height]);
    expect(findViolations(image, palette)).toEqual([]);
    expect(pixelHash(image)).toBe(hash);
  });

  it("has the pivot screw and the headshell where MASTER says they are", () => {
    const image = readMaster("arm-master");
    const opaque = (x: number, y: number) => image.data[(y * image.width + x) * 4 + 3] === 255;
    expect([opaque(15, 23), opaque(16, 23)]).toEqual([true, true]);
    expect(opaque(MASTER.stylus.x, MASTER.stylus.y)).toBe(true);
    expect(opaque(0, 0)).toBe(false);
  });

  it("refuses a master that does not exist", () => {
    expect(() => readMaster("no-such-master")).toThrow(/no-such-master/);
  });
});
