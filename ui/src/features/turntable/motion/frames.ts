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
 * Everything the arm layers need to show one instant. There is no shadow level:
 * the shadow is always the B2 frame of the current pose (G3 P2), so it is the
 * same in every state and only the lever and the light tell a lifted needle.
 */
export interface ArmTuple {
  /** Frame of the `arm` sheet (and of `arm-shadow`). */
  pose: number;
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

/**
 * The arm of a resting state. `progress` is the fraction of the side played;
 * it matters while the needle is on the record (`playing`, `needle_up`).
 */
export function armTuple(phase: Phase, progress: number | null): ArmTuple {
  switch (phase) {
    case "playing":
      return { pose: groovePose(progress), lever: "down", light: "off" };
    case "runout":
      return { pose: RUNOUT_POSE, lever: "down", light: "off" };
    case "needle_up":
      return { pose: groovePose(progress), lever: "up", light: "on" };
    case "cued":
    case "idle":
      return { pose: REST_POSE, lever: "up", light: "on" };
  }
}

/** Frame of `arm-shadow` for a tuple: the shadow of the arm's own pose, in every state. */
export function shadowFrame(arm: ArmTuple): number {
  return arm.pose;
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
