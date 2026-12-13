import type { TurntableSnapshot } from "../turntableState";
import { ARM_ANGLES, POSE_COUNT, armTuple, hasLiftedFrame, type ArmTuple } from "./frames";

/**
 * What changed between two snapshots, when it deserves a sequence: a record
 * placed on the platter or taken off, the needle dropped or lifted, the record
 * flipped (the other side of the same disc), another disc put on (eject, then
 * load), or the arm swung back to rest on a new choice.
 */
export type Transition = "load" | "eject" | "drop" | "lift" | "flip" | "changeDisc" | "swing";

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
/**
 * Ticks between the Lift and the lifted look, and between the Drop and the seated one, measured from
 * the approved prototype `70-needle-arm.gif`, panel A3 (5.68c): the look changes on the tick after the
 * Lift or the Drop, in one step each way. A floor: the look is never sooner than this.
 */
export const NEEDLE_LOOK_TICKS = 1;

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
 * playing running into the runout). `discOf` tells the disc a side is on: a
 * change of side on that disc is a flip, a change to another disc is
 * `changeDisc` (G3 D3). Without it, or with a side it does not know, it is a flip.
 */
export function transitionFor(
  previous: TurntableSnapshot | null,
  next: TurntableSnapshot,
  discOf: (side: number) => number | null = () => null,
): Transition | null {
  if (previous === null) return null;
  const [was, is] = [previous.phase, next.phase];
  if (was === "idle") return is === "idle" ? null : "load";
  if (is === "idle") return "eject";
  if (previous.album_id !== next.album_id) return "load";
  if (previous.side !== null && next.side !== null && previous.side !== next.side) {
    const [was_, is_] = [discOf(previous.side), discOf(next.side)];
    return was_ !== null && is_ !== null && was_ !== is_ ? "changeDisc" : "flip";
  }
  if (was !== "playing" && is === "playing") return "drop";
  if (was === "playing" && is === "needle_up") return "lift";
  if (was !== is && is === "cued") return "swing";
  return null;
}

const smoothstep = (t: number): number => t * t * (3 - 2 * t);

/**
 * The lever up and the light on at `pose`. `look` is the lifted look (R2-D12), which only a groove
 * pose has: the runout, the rest and the swing poses stay seated.
 */
const leverUpAt = (pose: number, look = false): ArmTuple => ({
  pose,
  lifted: look && hasLiftedFrame(pose),
  lever: "up",
  light: "on",
});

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
 * The arm moving lifted (lever up, light on) from one pose to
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
    frames.push(leverUpAt(pose));
  }
  return frames;
}

/**
 * The needle coming down in place: the pose is held with the lever up for two frames and the lever
 * goes down (with the light off) on the last one. An arm that shows the lifted look (`fromLifted`, a
 * Drop from the needle up) settles to its seated frame on the first tick after the Drop and no later
 * than the lever (R2-D12); one that has just swung in is seated already. The pose never changes.
 */
export function settleFrames(pose: number, fromLifted = false): ArmTuple[] {
  const down: ArmTuple = { pose, lifted: false, lever: "down", light: "off" };
  return [leverUpAt(pose, fromLifted), leverUpAt(pose), down];
}

/**
 * The needle coming up in place: the lever goes up and the light on at the first frame, then the pose is
 * held. With `rise` the lifted look shows from the tick after the Lift, during the platter's spin-down
 * (R2-D12). The pose never changes.
 */
export function liftFrames(pose: number, rise = true): ArmTuple[] {
  return [leverUpAt(pose), leverUpAt(pose, rise), leverUpAt(pose, rise)];
}

/**
 * The arm frames from one resting tuple to another: lift in place when the
 * lever is down, swing lifted when the pose changes, settle when the target
 * has the lever down. Empty when nothing changes. A lifted arm that has to
 * travel settles to its seated frame first, on its own pose, so no swing pose
 * is drawn lifted (the swing and rest poses have no lifted frames).
 */
export function armPath(from: ArmTuple, to: ArmTuple): ArmTuple[] {
  const frames: ArmTuple[] = [];
  const travels = from.pose !== to.pose;
  if (from.lever === "down" && (travels || to.lever === "up")) {
    // The needle comes up in place; the look rises only if the arm stays there lifted.
    frames.push(...liftFrames(from.pose, !travels && to.lifted));
  } else if (from.lifted && travels) {
    frames.push(leverUpAt(from.pose));
  }
  frames.push(...swingFrames(from.pose, to.pose));
  if (to.lever === "down" && (travels || from.lever === "up")) {
    frames.push(...settleFrames(to.pose, from.lifted && !travels));
  }
  return frames;
}

/**
 * The index of the first step that shows the side now on the platter. Until then the side
 * that is leaving stays drawn: for a flip until the flip frames start, for a disc change
 * until the eject slide has ended (the first load step is the first to show the new one).
 * Zero for every other transition.
 */
export function incomingAt(kind: Transition, steps: readonly MotionStep[]): number {
  if (kind === "flip") return Math.max(0, steps.findIndex((step) => step.flip !== null));
  if (kind === "changeDisc") return steps.findIndex((step) => step.slide >= 1) + 1;
  return 0;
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
  // A side or disc change: the arm goes back to rest first and stays there while the record
  // changes, then goes where the new state wants it (nowhere, for the cued state it ends in).
  const away = armTuple("cued", null);
  const armBack = armPath(from, away).map((frame): MotionStep => ({ arm: frame, slide: 0, flip: null }));
  const armOnward = armPath(away, to).map((frame): MotionStep => ({ arm: frame, slide: 0, flip: null }));
  const atRest = (slide: number, flip: number | null = null): MotionStep => ({ arm: away, slide, flip });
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
    case "flip":
      steps = [
        ...armBack,
        ...Array.from({ length: FLIP_FRAMES }, (_, index) => atRest(0, index)),
        ...armOnward,
      ];
      break;
    case "changeDisc":
      steps = [
        ...armBack,
        ...slideSteps(1).map((step) => ({ ...step, arm: away })),
        ...slideSteps(-1).map((step) => ({ ...step, arm: away })),
        ...armOnward,
      ];
      break;
    default:
      steps = armSteps(0);
  }
  if (steps.length === 0) return [final];
  // The cued state shows once the last flip frame has: it is a frame of its own.
  if (steps[steps.length - 1]!.flip !== null) steps.push(final);
  else steps[steps.length - 1] = final;
  return steps;
}
