// @vitest-environment node
import { armSheetPoses } from "../../../../scripts/art/sheets/arm.mjs";
import armShadowSheet from "../../../../scripts/art/sheets/arm-shadow.mjs";
import { readLayout } from "../../../../scripts/art/layout.mjs";
import { grooveRadii } from "../../../../scripts/art/tonearm.mjs";
import { REVOLUTIONS_PER_SECOND } from "./spin";
import { RING_MAX, RING_MIN, ringFrame, ringRadii } from "./rings";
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
  strobeIndex,
} from "./frames";
import type { Phase } from "../../../ipc/bindings/Phase";

describe("the arm sheet layout", () => {
  it("matches the poses the generator draws, in frame order", () => {
    const drawn = armSheetPoses(readLayout()) as number[];
    expect(ARM_ANGLES).toHaveLength(drawn.length);
    expect(POSE_COUNT).toBe(drawn.length);
    drawn.forEach((degrees, index) => expect(ARM_ANGLES[index]).toBeCloseTo(degrees, 2));
  });

  it("GROOVE_POSES has 33 entries and RUNOUT_POSE, REST_POSE and SWING_POSES follow at 33, 34 and 35 to 37", () => {
    expect(GROOVE_POSES).toBe(33);
    expect(RUNOUT_POSE).toBe(33);
    expect(REST_POSE).toBe(34);
    expect(SWING_POSES).toEqual([35, 36, 37]);
    expect(POSE_COUNT).toBe(38);
  });

  it("the arm sheet holds 38 poses: 33 grooves, runout, rest and three swing poses", () => {
    expect(ARM_ANGLES).toHaveLength(GROOVE_POSES + 1 + 1 + SWING_POSES.length);
    expect(armSheetPoses(readLayout())).toHaveLength(POSE_COUNT);
  });

  it("arm-shadow has one frame per arm pose", () => {
    expect(armShadowSheet.count).toBe(POSE_COUNT);
    for (let pose = 0; pose < POSE_COUNT; pose++) {
      expect(shadowFrame({ pose, lever: "down", light: "off" })).toBe(pose);
    }
  });
});

describe("groovePose", () => {
  it("is the groove under the stylus: one per ring radius, from the lead-in to the last groove", () => {
    expect(groovePose(0)).toBe(0);
    expect(groovePose(1)).toBe(32);
    expect(groovePose(0.5)).toBe(16);
    expect(groovePose(1 / 64 - 0.001)).toBe(0);
    expect(groovePose(1 / 64 + 0.001)).toBe(1);
  });

  it("clamps progress outside 0 to 1 and treats a missing or invalid one as the lead-in", () => {
    expect(groovePose(-3)).toBe(0);
    expect(groovePose(7)).toBe(32);
    expect(groovePose(null)).toBe(0);
    expect(groovePose(Number.NaN)).toBe(0);
  });

  it("the pose for every ring radius is the one generated for it, with no nearest-of-12 rounding", () => {
    const generated = grooveRadii() as number[];
    expect(generated).toHaveLength(GROOVE_POSES);
    for (let radius = RING_MIN; radius <= RING_MAX; radius++) {
      // A track boundary at this fraction of the side draws its ring at exactly this radius.
      const fraction = (RING_MAX - radius) / (RING_MAX - RING_MIN);
      const pose = groovePose(fraction);
      expect([radius, generated[pose]]).toEqual([radius, radius]);
      // `rings` frame 32 - i is the ring of groove i.
      expect([radius, ringFrame(radius)]).toEqual([radius, GROOVE_POSES - 1 - pose]);
    }
  });

  it("a track change puts the stylus on the new ring", () => {
    const generated = grooveRadii() as number[];
    for (const durations of [[200, 200], [100, 300], [200, 200, 200, 200], [300, 100, 100, 100, 100, 100], [120, 90, 240, 60, 180, 150, 30]]) {
      const radii = ringRadii(durations);
      const total = durations.reduce((sum, ms) => sum + ms, 0);
      let elapsed = 0;
      radii.forEach((ring, boundary) => {
        elapsed += durations[boundary]!;
        // Progress at the first instant of the next track: the stylus sits on that boundary's ring.
        expect([durations.join(), boundary, generated[groovePose(elapsed / total)]]).toEqual([durations.join(), boundary, ring]);
      });
    }
  });
});

describe("armTuple", () => {
  it("playing: the groove pose from progress, lever down, light off", () => {
    expect(armTuple("playing", 0.5)).toEqual({ pose: 16, lever: "down", light: "off" });
    expect(armTuple("playing", 1)).toMatchObject({ pose: 32 });
  });

  it("runout: the runout pose, lever down, light off", () => {
    expect(armTuple("runout", 1)).toEqual({ pose: RUNOUT_POSE, lever: "down", light: "off" });
  });

  it("needle up: the current groove pose, lever up, light on", () => {
    expect(armTuple("needle_up", 0.5)).toEqual({ pose: 16, lever: "up", light: "on" });
  });

  it("cued: the rest pose, lever up, light on", () => {
    expect(armTuple("cued", null)).toEqual({ pose: REST_POSE, lever: "up", light: "on" });
  });

  it("idle shows the arm parked like a cued record", () => {
    expect(armTuple("idle", null)).toEqual(armTuple("cued", null));
  });

  it("carries no shadow level: the shadow is the B2 frame of the pose in every state", () => {
    for (const phase of ["playing", "runout", "needle_up", "cued", "idle"] as Phase[]) {
      const tuple = armTuple(phase, 0.3);
      expect(Object.keys(tuple).sort()).toEqual(["lever", "light", "pose"]);
      expect(shadowFrame(tuple)).toBe(tuple.pose);
    }
  });
});

describe("shadow sheet addressing", () => {
  it("is drawn while the needle is down and while it is lifted: frames.ts no longer hides it while playing", () => {
    for (const phase of ["playing", "runout"] as Phase[]) expect(shadowFrame(armTuple(phase, 0.5))).not.toBeNull();
    for (const phase of ["needle_up", "cued", "idle"] as Phase[]) expect(shadowFrame(armTuple(phase, 0.5))).not.toBeNull();
  });

  it("picks the frame of the arm's own pose", () => {
    expect(shadowFrame({ pose: 4, lever: "down", light: "off" })).toBe(4);
    expect(shadowFrame({ pose: REST_POSE, lever: "up", light: "on" })).toBe(REST_POSE);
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
