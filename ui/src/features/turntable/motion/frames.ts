import type { Phase } from "../../../ipc/bindings/Phase";
import { RING_MAX, RING_MIN } from "./rings";

/**
 * Frame order of the `arm` sheet (G3 D2): the 33 grooves from the lead-in
 * inward (groove i has its stylus on ring radius 58 - i, so groove i matches
 * `rings` frame 32 - i), the runout, the rest, then the swing poses from the
 * rest toward the record. The `arm-shadow` sheet repeats that order, one B2
 * frame per pose.
 */
export const GROOVE_POSES = 33;
export const RUNOUT_POSE = 33;
export const REST_POSE = 34;
export const SWING_POSES = [35, 36, 37] as const;
export const POSE_COUNT = 38;

/**
 * The turn of each pose in degrees, in frame order (design: "Poses and
 * frame"). A test pins them to what the generator draws.
 */
export const ARM_ANGLES: readonly number[] = [
  12.97, 13.56, 14.16, 14.75, 15.34, 15.92, 16.51, 17.1, 17.69, 18.27, 18.86, 19.44, 20.03, 20.61, 21.2, 21.78,
  22.36, 22.94, 23.52, 24.1, 24.68, 25.26, 25.84, 26.42, 27, 27.58, 28.15, 28.73, 29.31, 29.89, 30.46, 31.04, 31.62,
  33.93, -5, -0.51, 3.98, 8.48,
];

/**
 * Where the lifted frames start (G3 round 2, R2-D6 and R2-D12). The `arm` sheet
 * holds the 38 poses and then the lifted arm of each groove pose k at 38 + k
 * (71 frames). The `arm-shadow` sheet holds the 38 B2 shadows, then the float of
 * groove pose k at 38 + k (the seated arm over the stretched shadow, R2-D6) and
 * the needle-up ground shadow of groove pose k at 71 + k (under the lifted arm,
 * R2-D12): 104 frames. A test pins both to what the sheets hold.
 */
export const LIFTED_FIRST = POSE_COUNT;
export const UP_FIRST = LIFTED_FIRST + GROOVE_POSES;

/**
 * Everything the arm layers need to show one instant. There is no shadow level:
 * the shadow is the B2 frame of the current pose (G3 P2) in every state except
 * two, the float while a side plays and the ground shadow of the lifted arm with
 * the needle up, and the lever and the light tell a lifted needle as before.
 */
export interface ArmTuple {
  /** The groove or swing pose: it is where the stylus is and never changes with the look. */
  pose: number;
  /** The lifted look (R2-D12): the headshell end 1 px up, over the needle-up ground shadow. */
  lifted: boolean;
  /** Frame of `cue-lever`: down is 0, up is 1. */
  lever: "down" | "up";
  /** Frame of `target-light`: off is 0, on is 1. */
  light: "off" | "on";
}

const finite = (value: number | null): value is number =>
  value !== null && Number.isFinite(value);

/**
 * The groove under the needle: progress 0 to 1 over the ring band. The same
 * radius and rounding as `ringRadii`, so at a track boundary the stylus sits
 * on that boundary's ring (G3 D2), clamped.
 */
export function groovePose(progress: number | null): number {
  if (!finite(progress)) return 0;
  const fraction = Math.min(1, Math.max(0, progress));
  return RING_MAX - Math.round(RING_MAX - fraction * (RING_MAX - RING_MIN));
}

/** A groove pose has a lifted frame; the runout, the rest and the swing poses have none. */
export const hasLiftedFrame = (pose: number): boolean => Number.isInteger(pose) && pose >= 0 && pose < GROOVE_POSES;

/**
 * The arm of a resting state. `progress` is the fraction of the side played;
 * it matters while the needle is on the record (`playing`, `needle_up`). With the
 * needle up the arm shows the lifted look (R2-D12) at every groove pose, over the
 * same groove pose as when playing; no other state is ever lifted.
 */
export function armTuple(phase: Phase, progress: number | null): ArmTuple {
  switch (phase) {
    case "playing":
      return { pose: groovePose(progress), lifted: false, lever: "down", light: "off" };
    case "runout":
      return { pose: RUNOUT_POSE, lifted: false, lever: "down", light: "off" };
    case "needle_up": {
      const pose = groovePose(progress);
      return { pose, lifted: hasLiftedFrame(pose), lever: "up", light: "on" };
    }
    case "cued":
    case "idle":
      return { pose: REST_POSE, lifted: false, lever: "up", light: "on" };
  }
}

/**
 * Frame of `arm` for a tuple: the pose, or 38 + pose for the lifted look at a
 * groove pose. It answers a frame index only and never changes the pose.
 */
export function armFrame(arm: ArmTuple): number {
  return arm.lifted && hasLiftedFrame(arm.pose) ? LIFTED_FIRST + arm.pose : arm.pose;
}

/**
 * Frame of `arm-shadow` for a tuple: the pose's own B2 frame, except at a groove
 * pose, where the lifted look has its ground shadow (71 + pose) and a float over
 * the seated arm has the stretched shadow (38 + pose). The lifted look wins, so
 * the float never stacks on it (G3 round 2, R2-D6 and R2-D12). Poses with no
 * lifted frame answer their own.
 */
export function shadowFrame(arm: ArmTuple, floatLift = false): number {
  if (!hasLiftedFrame(arm.pose)) return arm.pose;
  if (arm.lifted) return UP_FIRST + arm.pose;
  return floatLift ? LIFTED_FIRST + arm.pose : arm.pose;
}

/** A phase wrapped into [0, 1); anything unusable counts as 0. */
const wrap = (phase: number): number => {
  if (!Number.isFinite(phase)) return 0;
  return phase - Math.floor(phase);
};

/**
 * The disc step clock (G3 round 2, R2-D5): the platter turns in this many steps
 * a turn, 13.3 a second at full speed, and everything that shows the turning
 * changes on those steps and nowhere between them. The label turns 15 degrees
 * a step; the strobe and the sheen change on every second and every sixth step.
 * It is a multiple of the strobe's and the sheen's steps a turn, so each of their
 * changes falls on a step of this clock. The clock has no rate of its own: it is
 * the phase that `stepSpin` advances at `REVOLUTIONS_PER_SECOND`.
 */
export const DISC_STEPS_PER_TURN = 24;

/** Strobe frames the sheet holds, and how many steps a turn takes (6.7 a second at full speed). */
const STROBE_FRAMES = 6;
export const STROBE_STEPS_PER_TURN = 12;
const SHEEN_FRAMES = 4;
export const SHEEN_STEPS_PER_TURN = 4;

/** The step of the disc step clock for a phase: 0 to `DISC_STEPS_PER_TURN` - 1. */
export const discStep = (phase: number): number => Math.floor(wrap(phase) * DISC_STEPS_PER_TURN);

/** The shadow's float cycle: two turns of the disc step clock (about 3.6 s at full speed), R2-D6. */
export const SHADOW_CYCLE_STEPS = 2 * DISC_STEPS_PER_TURN;

/**
 * The steps of the cycle on which the shadow floats, measured from the approved
 * prototype `57-arm-lift.gif`, panel B2 (5.68b): lifted for one whole turn
 * (1,770 of the 1,800 ms) and seated for the other, in one step each way, so
 * steps 24 to 47 of the 48. It is a floor: a lift is never shorter than this
 * run and never starts or ends between two steps of the clock.
 */
export const LIFT_STEPS: readonly number[] = Array.from(
  { length: DISC_STEPS_PER_TURN },
  (_, i) => DISC_STEPS_PER_TURN + i,
);
const LIFT_SET: ReadonlySet<number> = new Set(LIFT_STEPS);

/**
 * Whether the shadow floats on this step: `turn` is the parity of the platter's
 * whole turns (`Spin.turn`) and `step` the disc step within the turn. A step
 * outside 0 to `DISC_STEPS_PER_TURN` - 1 is never lifted.
 */
export const shadowLifted = (turn: 0 | 1, step: number): boolean =>
  Number.isInteger(step) && step >= 0 && step < DISC_STEPS_PER_TURN && LIFT_SET.has(turn * DISC_STEPS_PER_TURN + step);

/**
 * Whether this is the first step of a lift, the only step on which one may begin: a lift is a whole
 * turn of the platter, so one that a sequence cut short is not rejoined part-way.
 */
export const shadowLiftStarts = (turn: 0 | 1, step: number): boolean =>
  shadowLifted(turn, step) && turn * DISC_STEPS_PER_TURN + step === LIFT_STEPS[0];

/** Frame of the `strobe` sheet; never above 10 changes a second at full speed. */
export const strobeIndex = (phase: number): number =>
  Math.floor(discStep(phase) / (DISC_STEPS_PER_TURN / STROBE_STEPS_PER_TURN)) % STROBE_FRAMES;

/** Frame of the `sheen` sheet; one pass of the highlight per turn. */
export const sheenIndex = (phase: number): number =>
  Math.floor(discStep(phase) / (DISC_STEPS_PER_TURN / SHEEN_STEPS_PER_TURN)) % SHEEN_FRAMES;

/**
 * The centre label turns with the platter, 360 degrees per revolution, in
 * steps of the disc step clock: it is still between steps, never interpolated.
 */
export const labelAngle = (phase: number): number => (discStep(phase) * 360) / DISC_STEPS_PER_TURN;
