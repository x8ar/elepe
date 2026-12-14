// @vitest-environment node
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import armSheet, { armSheetPoses } from "../../../../scripts/art/sheets/arm.mjs";
import armShadowSheet from "../../../../scripts/art/sheets/arm-shadow.mjs";
import { readLayout } from "../../../../scripts/art/layout.mjs";
import { grooveRadii } from "../../../../scripts/art/tonearm.mjs";
import { REVOLUTIONS_PER_SECOND } from "./spin";
import { RING_MAX, RING_MIN, ringFrame, ringRadii } from "./rings";
import {
  ARM_ANGLES,
  DISC_STEPS_PER_TURN,
  GROOVE_POSES,
  POSE_COUNT,
  REST_POSE,
  RUNOUT_POSE,
  SHEEN_STEPS_PER_TURN,
  STROBE_STEPS_PER_TURN,
  SWING_POSES,
  armTuple,
  discStep,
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

  it("the arm sheet holds the 38 poses and then the 33 lifted frames (71); arm-shadow holds the 38 poses, 33 float frames and 33 needle-up frames (104)", () => {
    expect(armSheet.count).toBe(POSE_COUNT + GROOVE_POSES);
    expect(armSheet.count).toBe(71);
    expect(armShadowSheet.count).toBe(POSE_COUNT + 2 * GROOVE_POSES);
    expect(armShadowSheet.count).toBe(104);
  });

  it("arm-shadow has one frame per arm pose in its first 38 frames (the lifted ones are addressed by 5.68g)", () => {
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
    expect(labelAngle(0.999)).toBe(345);
  });
});

/** Every non-test source file of `motion/` and `scene/`, by name. */
function motionSources(): Record<string, string> {
  const here = fileURLToPath(new URL(".", import.meta.url));
  const files: Record<string, string> = {};
  for (const dir of [here, join(here, "..", "scene")]) {
    for (const name of readdirSync(dir)) {
      if (/\.(ts|tsx|css)$/.test(name) && !/\.test\./.test(name)) {
        files[name] = readFileSync(join(dir, name), "utf8");
      }
    }
  }
  return files;
}

/** The distinct frame changes of `index` over one turn, counting the wrap from the last frame back to the first. */
function changesInATurn(index: (phase: number) => number, samples = 24_000): number {
  let changes = 0;
  let previous = index(0);
  for (let i = 1; i <= samples; i++) {
    const next = index((i / samples) % 1);
    if (next !== previous) changes += 1;
    previous = next;
  }
  return changes;
}

describe("the disc step clock (R2-D5, label in step)", () => {
  it("one constant, 24, sets the label step: the angle is floor(phase x 24) x 15", () => {
    expect(DISC_STEPS_PER_TURN).toBe(24);
    expect(labelAngle(0)).toBe(0);
    expect(labelAngle(0.0416)).toBe(0);
    expect(labelAngle(0.0417)).toBe(15);
    expect(labelAngle(0.25)).toBe(90);
    expect(labelAngle(0.999)).toBe(345);
  });

  it("the label angle changes only on a label step and is the same at every phase between two steps", () => {
    const angleOfStep = new Map<number, Set<number>>();
    for (let i = 0; i < 1000; i++) {
      const phase = i / 1000;
      const angles = angleOfStep.get(discStep(phase)) ?? new Set<number>();
      angles.add(labelAngle(phase));
      angleOfStep.set(discStep(phase), angles);
    }
    expect(angleOfStep.size).toBe(24);
    for (const [step, angles] of angleOfStep) expect([...angles], `step ${step}`).toEqual([step * 15]);
  });

  it("every strobe change falls on a label step: one strobe change for every two label steps", () => {
    const samples = 24_000;
    let strobeChanges = 0;
    let labelSteps = 0;
    for (let i = 1; i <= samples; i++) {
      const [before, now] = [((i - 1) / samples) % 1, (i / samples) % 1];
      const stepped = discStep(now) !== discStep(before);
      if (stepped) labelSteps += 1;
      if (strobeIndex(now) !== strobeIndex(before)) {
        strobeChanges += 1;
        expect(stepped, `strobe changed at phase ${now} between label steps`).toBe(true);
      }
    }
    expect(labelSteps).toBe(24);
    expect(strobeChanges).toBe(12);
  });

  it("the sheen changes on the same clock: every sheen change falls on a label step, 4 a turn, unchanged", () => {
    const samples = 24_000;
    for (let i = 1; i <= samples; i++) {
      const [before, now] = [((i - 1) / samples) % 1, (i / samples) % 1];
      if (sheenIndex(now) !== sheenIndex(before)) {
        expect(discStep(now), `sheen changed at phase ${now} between label steps`).not.toBe(discStep(before));
      }
    }
    expect(changesInATurn(sheenIndex)).toBe(4);
    expect(changesInATurn(strobeIndex)).toBe(12);
  });

  it("the rings never change: the radii come from the track durations alone and take no phase", () => {
    expect(ringRadii).toHaveLength(1);
  });

  it("the label step rate is DISC_STEPS_PER_TURN times REVOLUTIONS_PER_SECOND (13.3 a second today), with no rate of its own", () => {
    expect(DISC_STEPS_PER_TURN * REVOLUTIONS_PER_SECOND).toBeCloseTo(40 / 3, 10);
    // Five turns at full speed (9 s) take 120 label steps.
    const seconds = (5 * 1) / REVOLUTIONS_PER_SECOND;
    const dt = 0.001;
    let changes = 0;
    let previous = discStep(0);
    for (let t = dt; t <= seconds; t += dt) {
      const next = discStep((t * REVOLUTIONS_PER_SECOND) % 1);
      if (next !== previous) changes += 1;
      previous = next;
    }
    expect(changes).toBeGreaterThanOrEqual(119);
    expect(changes).toBeLessThanOrEqual(120);
  });

  it("the disc rate is one constant: the strobe, the sheen and the label are pure functions of the phase `stepSpin` advances", () => {
    // What the code does, not what its comments say.
    const code = Object.fromEntries(
      Object.entries(motionSources()).map(([name, text]) => [
        name,
        text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, ""),
      ]),
    );
    const readers = Object.entries(code)
      .filter(([, text]) => text.includes("REVOLUTIONS_PER_SECOND"))
      .map(([name]) => name);
    expect(readers).toEqual(["spin.ts"]);
    // The definition and the one read, in `stepSpin`.
    expect(code["spin.ts"]!.match(/REVOLUTIONS_PER_SECOND/g)).toHaveLength(2);
    expect(code["spin.ts"]).toMatch(/covered \* REVOLUTIONS_PER_SECOND/);
    // No other source carries a rate of its own.
    for (const [name, text] of Object.entries(code)) {
      if (name === "spin.ts") continue;
      expect(text, name).not.toMatch(/\b(rpm|revolutionsPerSecond|turnsPerSecond)\b|100\s*\/\s*180|\b0\.55\d*\b|\b13\.3\b/i);
    }
  });

  it("the clock is a multiple of the strobe's 12 and the sheen's 4 steps a turn", () => {
    expect(STROBE_STEPS_PER_TURN).toBe(12);
    expect(SHEEN_STEPS_PER_TURN).toBe(4);
    expect(DISC_STEPS_PER_TURN % STROBE_STEPS_PER_TURN).toBe(0);
    expect(DISC_STEPS_PER_TURN % SHEEN_STEPS_PER_TURN).toBe(0);
  });

  it("a phase out of range wraps like the strobe's, and one that is not a number reads as step 0, angle 0", () => {
    for (const phase of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, 1, 3]) {
      expect(discStep(phase), String(phase)).toBe(0);
      expect(labelAngle(phase), String(phase)).toBe(0);
    }
    expect(discStep(-0.25)).toBe(18);
    expect(labelAngle(-0.25)).toBe(270);
    expect(labelAngle(1.25)).toBe(90);
  });
});
