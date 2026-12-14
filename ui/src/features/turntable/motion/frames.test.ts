// @vitest-environment node
import { armSheetPoses } from "../../../../scripts/art/sheets/arm.mjs";
import { readLayout } from "../../../../scripts/art/layout.mjs";
import { REVOLUTIONS_PER_SECOND } from "./spin";
import {
  ARM_ANGLES,
  GROOVE_POSES,
  POSE_COUNT,
  REST_POSE,
  RUNOUT_POSE,
  SWING_POSES,
  armTuple,
  groovePose,
  labelAngle,
  sheenIndex,
  shadowFrame,
  shadowOffset,
  strobeIndex,
} from "./frames";

describe("the arm sheet layout", () => {
  it("matches the poses the generator draws, in frame order", () => {
    const drawn = armSheetPoses(readLayout()) as number[];
    expect(ARM_ANGLES).toHaveLength(drawn.length);
    expect(POSE_COUNT).toBe(drawn.length);
    drawn.forEach((degrees, index) => expect(ARM_ANGLES[index]).toBeCloseTo(degrees, 2));
  });

  it("orders grooves, runout, rest, then the swing poses toward the record", () => {
    expect(GROOVE_POSES).toBe(12);
    expect(RUNOUT_POSE).toBe(12);
    expect(REST_POSE).toBe(13);
    expect(SWING_POSES).toEqual([14, 15, 16]);
  });
});

describe("groovePose", () => {
  it("is the groove nearest to the progress, from the lead-in to the last groove", () => {
    expect(groovePose(0)).toBe(0);
    expect(groovePose(1)).toBe(11);
    expect(groovePose(0.5)).toBe(6);
    expect(groovePose(1 / 11 / 2 - 0.001)).toBe(0);
    expect(groovePose(1 / 11 / 2 + 0.001)).toBe(1);
  });

  it("clamps progress outside 0 to 1 and treats a missing or invalid one as the lead-in", () => {
    expect(groovePose(-3)).toBe(0);
    expect(groovePose(7)).toBe(11);
    expect(groovePose(null)).toBe(0);
    expect(groovePose(Number.NaN)).toBe(0);
  });
});

describe("armTuple", () => {
  it("playing: the groove pose from progress, no shadow, lever down, light off", () => {
    expect(armTuple("playing", 0.5)).toEqual({ pose: 6, shadow: 0, lever: "down", light: "off" });
    expect(armTuple("playing", 1)).toMatchObject({ pose: 11 });
  });

  it("runout: the runout pose, no shadow, lever down, light off", () => {
    expect(armTuple("runout", 1)).toEqual({
      pose: RUNOUT_POSE,
      shadow: 0,
      lever: "down",
      light: "off",
    });
  });

  it("needle up: the current groove pose, shadow 3, lever up, light on", () => {
    expect(armTuple("needle_up", 0.5)).toEqual({ pose: 6, shadow: 3, lever: "up", light: "on" });
  });

  it("cued: the rest pose, shadow 3, lever up, light on", () => {
    expect(armTuple("cued", null)).toEqual({ pose: REST_POSE, shadow: 3, lever: "up", light: "on" });
  });

  it("idle shows the arm parked like a cued record", () => {
    expect(armTuple("idle", null)).toEqual(armTuple("cued", null));
  });
});

describe("shadow sheet addressing", () => {
  it("draws no shadow for 0", () => {
    expect(shadowFrame({ pose: 4, shadow: 0, lever: "down", light: "off" })).toBeNull();
    expect(shadowOffset(0)).toBeNull();
  });

  it("picks the lifted-2 frames first and the lifted-3 frames after them", () => {
    expect(shadowFrame({ pose: 4, shadow: 2, lever: "down", light: "off" })).toBe(4);
    expect(shadowFrame({ pose: 4, shadow: 3, lever: "up", light: "on" })).toBe(POSE_COUNT + 4);
    expect(shadowFrame({ pose: REST_POSE, shadow: 3, lever: "up", light: "on" })).toBe(
      POSE_COUNT + REST_POSE,
    );
  });

  it("offsets the shadow by (k, k)", () => {
    expect(shadowOffset(2)).toEqual({ x: 2, y: 2 });
    expect(shadowOffset(3)).toEqual({ x: 3, y: 3 });
  });
});

describe("strobe, sheen and label", () => {
  it("indexes the strobe (6 frames) and sheen (4 frames) from the phase", () => {
    expect(strobeIndex(0)).toBe(0);
    expect(sheenIndex(0)).toBe(0);
    for (let i = 0; i < 200; i++) {
      const phase = i / 200;
      expect(strobeIndex(phase)).toBeGreaterThanOrEqual(0);
      expect(strobeIndex(phase)).toBeLessThan(6);
      expect(sheenIndex(phase)).toBeGreaterThanOrEqual(0);
      expect(sheenIndex(phase)).toBeLessThan(4);
    }
  });

  it("advances through every strobe frame in a turn", () => {
    const seen = new Set<number>();
    for (let i = 0; i < 1000; i++) seen.add(strobeIndex(i / 1000));
    expect(seen.size).toBe(6);
    const sheen = new Set<number>();
    for (let i = 0; i < 1000; i++) sheen.add(sheenIndex(i / 1000));
    expect(sheen.size).toBe(4);
  });

  it("changes frame at most 10 times a second at full speed", () => {
    const dt = 0.001;
    const rate = (index: (phase: number) => number) => {
      let changes = 0;
      let previous = index(0);
      for (let t = dt; t <= 1; t += dt) {
        const next = index((t * REVOLUTIONS_PER_SECOND) % 1);
        if (next !== previous) changes += 1;
        previous = next;
      }
      return changes;
    };
    expect(rate(strobeIndex)).toBeLessThanOrEqual(10);
    expect(rate(sheenIndex)).toBeLessThanOrEqual(10);
  });

  it("clamps a phase outside one turn by wrapping it", () => {
    expect(strobeIndex(1)).toBe(strobeIndex(0));
    expect(strobeIndex(-0.25)).toBe(strobeIndex(0.75));
    expect(strobeIndex(Number.NaN)).toBe(0);
  });

  it("turns the label by 360 degrees per revolution", () => {
    expect(labelAngle(0)).toBe(0);
    expect(labelAngle(0.25)).toBe(90);
    expect(labelAngle(0.5)).toBe(180);
  });
});
