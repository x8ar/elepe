// @vitest-environment node
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import armSheet, { armSheetPoses, LIFTED_FRAMES, POSE_FRAMES } from "../../../../scripts/art/sheets/arm.mjs";
import armShadowSheet, { FLOAT_FIRST, UP_FIRST as SHEET_UP_FIRST } from "../../../../scripts/art/sheets/arm-shadow.mjs";
import { readLayout } from "../../../../scripts/art/layout.mjs";
import { grooveRadii } from "../../../../scripts/art/tonearm.mjs";
import { REVOLUTIONS_PER_SECOND } from "./spin";
import { RING_MAX, RING_MIN, ringFrame, ringRadii } from "./rings";
import {
  ARM_ANGLES,
  DISC_STEPS_PER_TURN,
  GROOVE_POSES,
  LIFTED_FIRST,
  LIFT_STEPS,
  POSE_COUNT,
  REST_POSE,
  RUNOUT_POSE,
  SHADOW_CYCLE_STEPS,
  SHEEN_STEPS_PER_TURN,
  STROBE_STEPS_PER_TURN,
  SWING_POSES,
  UP_FIRST,
  armFrame,
  armTuple,
  discStep,
  groovePose,
  labelAngle,
  sheenIndex,
  shadowFrame,
  shadowLiftStarts,
  shadowLifted,
  strobeIndex,
  type ArmTuple,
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
      expect(shadowFrame({ pose, lever: "down", light: "off", lifted: false })).toBe(pose);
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
    expect(armTuple("playing", 0.5)).toEqual({ pose: 16, lever: "down", light: "off", lifted: false });
    expect(armTuple("playing", 1)).toMatchObject({ pose: 32 });
  });

  it("runout: the runout pose, lever down, light off", () => {
    expect(armTuple("runout", 1)).toEqual({ pose: RUNOUT_POSE, lever: "down", light: "off", lifted: false });
  });

  it("needle up: the current groove pose, lever up, light on, and the lifted look (R2-D12)", () => {
    expect(armTuple("needle_up", 0.5)).toEqual({ pose: 16, lever: "up", light: "on", lifted: true });
  });

  it("cued: the rest pose, lever up, light on", () => {
    expect(armTuple("cued", null)).toEqual({ pose: REST_POSE, lever: "up", light: "on", lifted: false });
  });

  it("idle shows the arm parked like a cued record", () => {
    expect(armTuple("idle", null)).toEqual(armTuple("cued", null));
  });

  it("carries no shadow level: the shadow is the B2 frame of the pose in every state where the arm is seated", () => {
    for (const phase of ["playing", "runout", "cued", "idle"] as Phase[]) {
      const tuple = armTuple(phase, 0.3);
      expect(Object.keys(tuple).sort()).toEqual(["lever", "lifted", "light", "pose"]);
      expect(shadowFrame(tuple)).toBe(tuple.pose);
    }
  });

  it("the lifted look is the needle up and nothing else: playing, runout, cued and idle are seated", () => {
    for (const phase of ["playing", "runout", "cued", "idle"] as Phase[]) {
      expect(armTuple(phase, 0.3).lifted, phase).toBe(false);
    }
    expect(armTuple("needle_up", 0.3).lifted).toBe(true);
  });

  it("with the needle up the look is at every groove pose from 0 to 32, over the same pose as when playing", () => {
    for (let i = 0; i <= 64; i++) {
      const progress = i / 64;
      const up = armTuple("needle_up", progress);
      expect(up.lifted, `progress ${progress}`).toBe(true);
      expect(up.pose, `progress ${progress}`).toBe(armTuple("playing", progress).pose);
      expect(up.pose).toBeLessThan(GROOVE_POSES);
    }
    for (const odd of [null, Number.NaN, -1, 7]) {
      expect(armTuple("needle_up", odd)).toMatchObject({ pose: groovePose(odd), lifted: true });
    }
  });

  it("with the needle up the arm is the lifted frame and the shadow the needle-up ground shadow, at every groove pose", () => {
    for (let i = 0; i <= 32; i++) {
      const up = armTuple("needle_up", i / 32);
      expect(armFrame(up)).toBe(LIFTED_FIRST + up.pose);
      expect(shadowFrame(up)).toBe(UP_FIRST + up.pose);
      // The float cannot be stacked on it.
      expect(shadowFrame(up, true)).toBe(UP_FIRST + up.pose);
    }
  });
});

describe("shadow sheet addressing", () => {
  it("is drawn while the needle is down and while it is lifted: frames.ts no longer hides it while playing", () => {
    for (const phase of ["playing", "runout"] as Phase[]) expect(shadowFrame(armTuple(phase, 0.5))).not.toBeNull();
    for (const phase of ["needle_up", "cued", "idle"] as Phase[]) expect(shadowFrame(armTuple(phase, 0.5))).not.toBeNull();
  });

  it("picks the frame of the arm's own pose", () => {
    expect(shadowFrame({ pose: 4, lever: "down", light: "off", lifted: false })).toBe(4);
    expect(shadowFrame({ pose: REST_POSE, lever: "up", light: "on", lifted: false })).toBe(REST_POSE);
  });
});

const seated = (pose: number): ArmTuple => ({ pose, lever: "down", light: "off", lifted: false });
const raised = (pose: number): ArmTuple => ({ pose, lever: "up", light: "on", lifted: true });
const grooves = Array.from({ length: GROOVE_POSES }, (_, pose) => pose);
const notGrooves = Array.from({ length: POSE_COUNT - GROOVE_POSES }, (_, i) => GROOVE_POSES + i);

describe("the lift rule (R2-D6, measured in 5.68b from 57-arm-lift.gif, panel B2)", () => {
  /** `shadowLifted` at every step of `turns` whole turns, turn parity alternating from `firstTurn`. */
  const lifted = (turns: number, firstTurn: 0 | 1 = 0): boolean[] =>
    Array.from({ length: turns * DISC_STEPS_PER_TURN }, (_, i) =>
      shadowLifted(((firstTurn + Math.floor(i / DISC_STEPS_PER_TURN)) % 2) as 0 | 1, i % DISC_STEPS_PER_TURN),
    );
  const risingEdges = (flags: boolean[]): number[] =>
    flags.flatMap((on, i) => (on && !flags[(i + flags.length - 1) % flags.length] ? [i] : []));

  it("the cycle is two turns of the disc step clock: 48 steps", () => {
    expect(SHADOW_CYCLE_STEPS).toBe(2 * DISC_STEPS_PER_TURN);
    expect(SHADOW_CYCLE_STEPS).toBe(48);
  });

  it("the lift lasts at least the steps measured from the GIF (24, a whole turn) and is one contiguous run, so it settles no faster", () => {
    expect(LIFT_STEPS.length).toBeGreaterThanOrEqual(24);
    LIFT_STEPS.forEach((step, i) => i > 0 && expect(step).toBe(LIFT_STEPS[i - 1]! + 1));
    const cycle = lifted(2);
    expect(cycle.filter(Boolean).length).toBeGreaterThanOrEqual(24);
    // One run in the cycle, not a flicker of short ones.
    expect(risingEdges(cycle)).toHaveLength(1);
  });

  it("the table is the GIF's: lifted on steps 24 to 47 of the 48-step cycle, seated on 0 to 23", () => {
    expect(LIFT_STEPS).toEqual(Array.from({ length: 24 }, (_, i) => 24 + i));
    expect(lifted(2).map((on, i) => [i, on])).toEqual(Array.from({ length: 48 }, (_, i) => [i, i >= 24]));
  });

  it("the lift period is at least two turns: no two lifts start fewer than 48 steps apart, and at most one lift in any 48 steps", () => {
    const flags = lifted(8);
    const starts = risingEdges(flags);
    expect(starts.length).toBeGreaterThanOrEqual(3);
    starts.forEach((start, i) => i > 0 && expect(start - starts[i - 1]!).toBeGreaterThanOrEqual(48));
    for (let from = 0; from + 48 <= flags.length; from++) {
      const window = flags.slice(from, from + 48);
      const edges = window.filter((on, i) => on && i > 0 && !window[i - 1]).length;
      expect(edges, `window from step ${from}`).toBeLessThanOrEqual(1);
    }
  });

  it("is phased on the disc step clock: every change of the lift coincides with a change of the disc step", () => {
    const samples = 24_000;
    // Integer arithmetic: sample i of a turn is at phase i / samples, so no float drift reaches a step edge.
    const at = (i: number): { turn: 0 | 1; phase: number } => ({
      turn: (Math.floor(i / samples) % 2) as 0 | 1,
      phase: (i % samples) / samples,
    });
    let changes = 0;
    for (let i = 1; i <= 4 * samples; i++) {
      const [before, now] = [at(i - 1), at(i)];
      const [was, is] = [shadowLifted(before.turn, discStep(before.phase)), shadowLifted(now.turn, discStep(now.phase))];
      if (was !== is) {
        changes += 1;
        expect(discStep(now.phase), `the lift changed at sample ${i} between disc steps`).not.toBe(discStep(before.phase));
      }
    }
    // Two turns a cycle, four turns sampled: it rises twice and settles twice (the last settle is the wrap).
    expect(changes).toBe(4);
  });

  it("a lift may begin only on its first step (step 0 of the odd turn), so it always runs a whole turn", () => {
    const starts = [0, 1].flatMap((turn) =>
      Array.from({ length: DISC_STEPS_PER_TURN }, (_, step) => (shadowLiftStarts(turn as 0 | 1, step) ? [turn, step] : [])),
    ).filter((start) => start.length > 0);
    expect(starts).toEqual([[1, 0]]);
    expect(shadowLiftStarts(1, 0)).toBe(shadowLifted(1, 0));
    expect(shadowLiftStarts(1, 5)).toBe(false);
    expect(shadowLiftStarts(0, 0)).toBe(false);
    expect(shadowLiftStarts(1, -1)).toBe(false);
  });

  it("reads only the turn parity and the step, and a step outside the turn never lifts", () => {
    expect(shadowLifted(0, 23)).toBe(false);
    expect(shadowLifted(1, 0)).toBe(true);
    expect(shadowLifted(1, 23)).toBe(true);
    expect(shadowLifted(0, 0)).toBe(false);
    expect(shadowLifted(0, -1)).toBe(false);
    expect(shadowLifted(1, DISC_STEPS_PER_TURN)).toBe(false);
  });
});

describe("the lifted frame addressing (5.68e sheets: arm 71 frames, arm-shadow 104)", () => {
  it("LIFTED_FIRST and UP_FIRST are the sheets' own layout: the poses, then the lifted arm, the float and the needle-up set", () => {
    expect(LIFTED_FIRST).toBe(POSE_COUNT);
    expect(LIFTED_FIRST).toBe(POSE_FRAMES);
    expect(LIFTED_FIRST).toBe(FLOAT_FIRST);
    expect(UP_FIRST).toBe(71);
    expect(UP_FIRST).toBe(LIFTED_FIRST + GROOVE_POSES);
    expect(UP_FIRST).toBe(SHEET_UP_FIRST);
    expect(LIFTED_FRAMES).toBe(GROOVE_POSES);
    expect(armSheet.count).toBe(LIFTED_FIRST + GROOVE_POSES);
    expect(armShadowSheet.count).toBe(UP_FIRST + GROOVE_POSES);
  });

  it("the arm of groove pose k is lifted as frame 38 + k, for every k from 0 to 32", () => {
    for (const k of grooves) expect(armFrame(raised(k)), `pose ${k}`).toBe(38 + k);
  });

  it("the float of groove pose k is the shadow frame 38 + k, under the seated arm", () => {
    for (const k of grooves) expect(shadowFrame(seated(k), true), `pose ${k}`).toBe(38 + k);
  });

  it("the needle-up ground shadow of groove pose k is frame 71 + k, under the lifted arm", () => {
    for (const k of grooves) expect(shadowFrame(raised(k)), `pose ${k}`).toBe(71 + k);
  });

  it("a seated arm with no float is the pose, for the arm and for the shadow, at every pose", () => {
    for (let pose = 0; pose < POSE_COUNT; pose++) {
      expect(armFrame(seated(pose))).toBe(pose);
      expect(shadowFrame(seated(pose))).toBe(pose);
      expect(shadowFrame(seated(pose), false)).toBe(pose);
    }
  });

  it("a pose outside the grooves never has a lifted frame, even when asked: runout, rest and the swing", () => {
    for (const pose of notGrooves) {
      expect(armFrame(raised(pose)), `arm ${pose}`).toBe(pose);
      expect(shadowFrame(raised(pose)), `needle up ${pose}`).toBe(pose);
      expect(shadowFrame(seated(pose), true), `float ${pose}`).toBe(pose);
      expect(shadowFrame(raised(pose), true), `both ${pose}`).toBe(pose);
    }
    expect(notGrooves).toEqual([RUNOUT_POSE, REST_POSE, ...SWING_POSES]);
  });

  it("the lifted frames never change the pose: the tuple goes in, only a frame index comes out, and the pose is recoverable from it", () => {
    const poseOfArmFrame = (frame: number): number => (frame >= LIFTED_FIRST ? frame - LIFTED_FIRST : frame);
    const poseOfShadowFrame = (frame: number): number =>
      frame >= UP_FIRST ? frame - UP_FIRST : frame >= LIFTED_FIRST ? frame - LIFTED_FIRST : frame;
    for (let pose = 0; pose < POSE_COUNT; pose++) {
      for (const look of [seated(pose), raised(pose)]) {
        const frozen = Object.freeze({ ...look });
        for (const float of [false, true]) {
          expect(poseOfArmFrame(armFrame(frozen))).toBe(pose);
          expect(poseOfShadowFrame(shadowFrame(frozen, float))).toBe(pose);
        }
        expect(frozen).toEqual(look);
      }
    }
  });

  it("the arm frame is a frame of the arm sheet and the shadow frame one of arm-shadow, always", () => {
    for (let pose = 0; pose < POSE_COUNT; pose++) {
      for (const look of [seated(pose), raised(pose)]) {
        expect(armFrame(look)).toBeLessThan(armSheet.count);
        for (const float of [false, true]) expect(shadowFrame(look, float)).toBeLessThan(armShadowSheet.count);
      }
    }
  });

  it("a lifted arm and a float together give the one needle-up frame, never the float's index: they never stack", () => {
    for (const k of grooves) {
      expect(shadowFrame(raised(k), true), `pose ${k}`).toBe(shadowFrame(raised(k), false));
      expect(shadowFrame(raised(k), true), `pose ${k}`).toBe(UP_FIRST + k);
      expect(shadowFrame(raised(k), true), `pose ${k}`).not.toBe(LIFTED_FIRST + k);
    }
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
