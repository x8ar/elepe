import type { TurntableSnapshot } from "../turntableState";
import { ARM_ANGLES, POSE_COUNT, type ArmTuple } from "./frames";

/**
 * What changed between two snapshots, when it deserves a sequence: a record
 * placed on the platter or taken off, the needle dropped or lifted, the record
 * flipped, or the arm swung back to rest on a new choice.
 */
export type Transition = "load" | "eject" | "drop" | "lift" | "flip" | "swing";

/** Every sequence plays at 12 frames a second. */
export const FRAME_MS = 1000 / 12;
/** The longest swing, in frames. */
export const MAX_SWING_FRAMES = 8;
/** Frames the record takes to slide in or out. */
export const SLIDE_FRAMES = 6;
/** Frames of the `flip` sheet. */
export const FLIP_FRAMES = 6;
/** About one frame per this many degrees of travel, within 1 to 8 frames. */
const DEGREES_PER_FRAME = 4;

/** One frame of a sequence. */
export interface MotionStep {
  arm: ArmTuple;
  /** How far the record is off the platter, from 0 (seated) to 1 (out of the bay). */
  slide: number;
  /** Frame of the `flip` sheet standing in for the record, or null. */
  flip: number | null;
}

/**
 * The transition between two successive snapshots, or null when the arm and
 * the record just follow the state (the first snapshot, unchanged phases, or
 * playing running into the runout).
 */
export function transitionFor(
  previous: TurntableSnapshot | null,
  next: TurntableSnapshot,
): Transition | null {
  if (previous === null) return null;
  const [was, is] = [previous.phase, next.phase];
  if (was === "idle") return is === "idle" ? null : "load";
  if (is === "idle") return "eject";
  if (previous.album_id !== next.album_id) return "load";
  if (previous.side !== null && next.side !== null && previous.side !== next.side) return "flip";
  if (was !== "playing" && is === "playing") return "drop";
  if (was === "playing" && is === "needle_up") return "lift";
  if (was !== is && is === "cued") return "swing";
  return null;
}

const smoothstep = (t: number): number => t * t * (3 - 2 * t);

const liftedAt = (pose: number): ArmTuple => ({ pose, shadow: 3, lever: "up", light: "on" });

/** The pose whose turn is nearest to `degrees`. */
function nearestPose(degrees: number): number {
  let best = 0;
  for (let pose = 1; pose < POSE_COUNT; pose++) {
    const distance = Math.abs((ARM_ANGLES[pose] ?? 0) - degrees);
    if (distance < Math.abs((ARM_ANGLES[best] ?? 0) - degrees)) best = pose;
  }
  return best;
}

/**
 * The arm moving lifted (shadow 3, lever up, light on) from one pose to
 * another. The angle follows a smoothstep and each frame shows the nearest
 * pose, so a pose is held until the eased angle reaches the next one. The
 * starting pose is already on screen, so the frames are the steps after it.
 */
export function swingFrames(from: number, to: number): ArmTuple[] {
  const [a, b] = [ARM_ANGLES[from] ?? 0, ARM_ANGLES[to] ?? 0];
  if (from === to) return [];
  const count = Math.min(
    MAX_SWING_FRAMES,
    Math.max(1, Math.ceil(Math.abs(b - a) / DEGREES_PER_FRAME)),
  );
  const frames: ArmTuple[] = [];
  for (let step = 1; step <= count; step++) {
    const pose = step === count ? to : nearestPose(a + (b - a) * smoothstep(step / count));
    frames.push(liftedAt(pose));
  }
  return frames;
}

/**
 * The needle coming down in place: the shadow closes 3, 2, 0 and the lever
 * goes down (with the light off) on the last frame.
 */
export function settleFrames(pose: number): ArmTuple[] {
  return [
    liftedAt(pose),
    { pose, shadow: 2, lever: "up", light: "on" },
    { pose, shadow: 0, lever: "down", light: "off" },
  ];
}

/** The needle coming up in place: the drop in reverse. */
export function liftFrames(pose: number): ArmTuple[] {
  return settleFrames(pose).reverse();
}

/**
 * The arm frames from one resting tuple to another: lift in place when the
 * lever is down, swing lifted when the pose changes, settle when the target
 * has the lever down. Empty when nothing changes.
 */
export function armPath(from: ArmTuple, to: ArmTuple): ArmTuple[] {
  const frames: ArmTuple[] = [];
  const travels = from.pose !== to.pose;
  if (from.lever === "down" && (travels || to.lever === "up")) {
    frames.push(...liftFrames(from.pose));
  }
  frames.push(...swingFrames(from.pose, to.pose));
  if (to.lever === "down" && (travels || from.lever === "up")) {
    frames.push(...settleFrames(to.pose));
  }
  return frames;
}

/**
 * The frames of a transition, from the arm tuple before it to the one after.
 * With reduced motion it is the final frame alone. There is always at least
 * one step, and the last is the resting frame of the new state.
 */
export function sequenceFor(
  kind: Transition,
  from: ArmTuple,
  to: ArmTuple,
  reducedMotion = false,
): MotionStep[] {
  const finalSlide = kind === "eject" ? 1 : 0;
  const final: MotionStep = { arm: to, slide: finalSlide, flip: null };
  if (reducedMotion) return [final];

  const arm = armPath(from, to);
  const armSteps = (slide: number): MotionStep[] =>
    arm.map((frame) => ({ arm: frame, slide, flip: null }));
  const slideSteps = (direction: 1 | -1): MotionStep[] =>
    Array.from({ length: SLIDE_FRAMES }, (_, index) => {
      const eased = smoothstep((index + 1) / SLIDE_FRAMES);
      return { arm: to, slide: direction === 1 ? eased : 1 - eased, flip: null };
    });

  let steps: MotionStep[];
  switch (kind) {
    case "load":
      steps = [...armSteps(1), ...slideSteps(-1)];
      break;
    case "eject":
      steps = [...armSteps(0), ...slideSteps(1)];
      break;
    case "flip": {
      const length = Math.max(arm.length, FLIP_FRAMES + 1);
      steps = Array.from({ length }, (_, index) => ({
        arm: arm[index] ?? to,
        slide: 0,
        flip: index < FLIP_FRAMES ? index : null,
      }));
      break;
    }
    default:
      steps = armSteps(0);
  }
  if (steps.length === 0) return [final];
  steps[steps.length - 1] = final;
  return steps;
}
