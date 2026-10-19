import type { Phase } from "../../../ipc/bindings/Phase";

/**
 * Frame order of the `arm` sheet: the 12 grooves from the lead-in inward, the
 * runout, the rest, then the swing poses from the rest toward the record. The
 * `arm-shadow` sheet repeats that order twice: lifted 2, then lifted 3.
 */
export const GROOVE_POSES = 12;
export const RUNOUT_POSE = 12;
export const REST_POSE = 13;
export const SWING_POSES = [14, 15, 16] as const;
export const POSE_COUNT = 17;

/**
 * The turn of each pose in degrees, in frame order (design: "Tonearm round 2"
 * follow-ups). A test pins them to what the generator draws.
 */
export const ARM_ANGLES: readonly number[] = [
  12.97, 14.69, 16.41, 18.11, 19.82, 21.51, 23.2, 24.89, 26.58, 28.26, 29.94, 31.62, 33.93, -5,
  -0.51, 3.98, 8.48,
];

export type ArmShadow = 0 | 2 | 3;

/** Everything the arm layers need to show one instant. */
export interface ArmTuple {
  /** Frame of the `arm` sheet. */
  pose: number;
  /** 0 hides the shadow; 2 and 3 pick the lifted frames and their (k, k) offset. */
  shadow: ArmShadow;
  /** Frame of `cue-lever`: down is 0, up is 1. */
  lever: "down" | "up";
  /** Frame of `target-light`: off is 0, on is 1. */
  light: "off" | "on";
}

const finite = (value: number | null): value is number =>
  value !== null && Number.isFinite(value);

/** The groove under the needle: progress 0 to 1 over the 12 grooves, clamped. */
export function groovePose(progress: number | null): number {
  if (!finite(progress)) return 0;
  return Math.round(Math.min(1, Math.max(0, progress)) * (GROOVE_POSES - 1));
}

/**
 * The arm of a resting state. `progress` is the fraction of the side played;
 * it matters while the needle is on the record (`playing`, `needle_up`).
 */
export function armTuple(phase: Phase, progress: number | null): ArmTuple {
  switch (phase) {
    case "playing":
      return { pose: groovePose(progress), shadow: 0, lever: "down", light: "off" };
    case "runout":
      return { pose: RUNOUT_POSE, shadow: 0, lever: "down", light: "off" };
    case "needle_up":
      return { pose: groovePose(progress), shadow: 3, lever: "up", light: "on" };
    case "cued":
    case "idle":
      return { pose: REST_POSE, shadow: 3, lever: "up", light: "on" };
  }
}

/** Frame of `arm-shadow` for a tuple, or null when no shadow is drawn. */
export function shadowFrame(arm: ArmTuple): number | null {
  if (arm.shadow === 0) return null;
  return (arm.shadow === 2 ? 0 : POSE_COUNT) + arm.pose;
}

/** Where the shadow lands relative to the arm, in art pixels. */
export function shadowOffset(shadow: ArmShadow): { x: number; y: number } | null {
  return shadow === 0 ? null : { x: shadow, y: shadow };
}

/** A phase wrapped into [0, 1); anything unusable counts as 0. */
const wrap = (phase: number): number => {
  if (!Number.isFinite(phase)) return 0;
  return phase - Math.floor(phase);
};

/** Strobe frames the sheet holds, and how many steps a turn takes (6.7 a second at full speed). */
const STROBE_FRAMES = 6;
const STROBE_STEPS_PER_TURN = 12;
const SHEEN_FRAMES = 4;
const SHEEN_STEPS_PER_TURN = 4;

/** Frame of the `strobe` sheet; never above 10 changes a second at full speed. */
export const strobeIndex = (phase: number): number =>
  Math.floor(wrap(phase) * STROBE_STEPS_PER_TURN) % STROBE_FRAMES;

/** Frame of the `sheen` sheet; one pass of the highlight per turn. */
export const sheenIndex = (phase: number): number =>
  Math.floor(wrap(phase) * SHEEN_STEPS_PER_TURN) % SHEEN_FRAMES;

/** The centre label turns with the platter: 360 degrees per revolution. */
export const labelAngle = (phase: number): number => phase * 360;
