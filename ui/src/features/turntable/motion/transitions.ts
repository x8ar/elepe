import { bayCover, type Rect } from "../scene/layout";
import type { TurntableSnapshot } from "../turntableState";
import { ARM_ANGLES, POSE_COUNT, armTuple, hasLiftedFrame, type ArmTuple } from "./frames";
import { COVER_TICKS, DIM_TICKS, GROW_TICKS, HOLD_TICKS, LAND_TICKS, OUT_TICKS, changeDiscTrip, ejectTrip, loadTrip, type Trip } from "./trip";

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
/**
 * Ticks each look of the flip is held, measured from the approved prototype `58-flip.gif` (5.68k, ticks
 * of 83 ms, the generator's timeline). They are floors (the timing slack rule): a longer hold is allowed
 * where the look reads better, a shorter one is not. Each squash step (70 %, 35 %, the edge, 35 %, 70 %)
 * and the lifted 100 % of the new side is held `SQUASH_HOLD_TICKS`; each of the two raise steps
 * `LIFT_TICKS`; the lowering to the last lift `DROP_TICKS`. The flip is 15 ticks in all, about 1.25 s.
 */
export const SQUASH_HOLD_TICKS = 2;
export const LIFT_TICKS = 1;
export const DROP_TICKS = 1;
/** About one frame per this many degrees of travel, within 1 to 8 frames. */
const DEGREES_PER_FRAME = 4;
/**
 * Ticks between the Lift and the lifted look, and between the Drop and the seated one, measured from
 * the approved prototype `70-needle-arm.gif`, panel A3 (5.68c): the look changes on the tick after the
 * Lift or the Drop, in one step each way. A floor: the look is never sooner than this.
 */
export const NEEDLE_LOOK_TICKS = 1;

/**
 * The record in the middle of a same-disc flip (R2-D8): how much of its width it keeps (100 %, 70 %, 35 %,
 * or the edge on its own), which side's rings it shows (`before`: the side that was up, up to and including
 * the edge, which draws none; `after`: the side that comes up) and how far it is raised off the platter, in
 * art pixels (0 to 2). The shadow under it stays at the record's seat, whatever the lift.
 */
export interface Squash {
  width: 100 | 70 | 35 | "edge";
  half: "before" | "after";
  lift: 0 | 1 | 2;
}

/** One frame of a sequence. */
export interface MotionStep {
  arm: ArmTuple;
  /**
   * The record is off the platter: true exactly while the trip's disc is away (a load before its landing, an
   * eject after its lift, a disc change from its lift to its landing), while an arm goes back to rest with the platter empty
   * before another record's load and, for an eject, on the resting frame. The scene hides the seated record then.
   */
  away: boolean;
  /**
   * The shelf panel's level on this step (R3-3): 16 whole, below it hidden whole (R5-7). A trip's ticks carry the
   * trip's own level (the hiding of a load, the return of an eject); every other step has the panel hidden while a record
   * is on and whole once an eject is over, so the `final` step of an eject is 16 on the very tick the overlay lets go.
   */
  shelf: number;
  /** The squashed, raised record of a same-disc flip, or null while the record is seated at full width. */
  squash: Squash | null;
  /** The tick of a load, an eject or a disc change (R2-D2, R2-D3), or null on every other step and on the resting frame. */
  trip: Trip | null;
  /**
   * The last hold tick of a load: the engine stays on it until the record's data is ready, however long that takes,
   * and goes on from it on the first tick the data is. Absent on every other step.
   */
  wait?: boolean;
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
 * that is leaving stays drawn: for a flip until the edge has passed (the first step of half
 * `after`), for a disc change until the leaving disc is in the sleeve, so the arriving disc
 * carries the new side's own rings from its first tick (R3-1: trip tick 31 of 60, the first of
 * the arriving disc's way out). Zero for every other transition.
 */
export function incomingAt(kind: Transition, steps: readonly MotionStep[]): number {
  if (kind === "flip") return Math.max(0, steps.findIndex((step) => step.squash?.half === "after"));
  if (kind === "changeDisc") {
    const first = steps.findIndex((step) => step.trip !== null);
    return first < 0 ? 0 : first + DIM_TICKS + LAND_TICKS + GROW_TICKS + OUT_TICKS;
  }
  return 0;
}

/**
 * The looks of a flip and the ticks each is held (see `SQUASH_HOLD_TICKS`): lift 1, lift 2, then 70 %,
 * 35 %, the edge, 35 % and 70 % of the width at lift 2, the other side's full width at lift 2, lift 1.
 */
const FLIP_LOOKS: readonly (readonly [Squash, number])[] = [
  [{ width: 100, half: "before", lift: 1 }, LIFT_TICKS],
  [{ width: 100, half: "before", lift: 2 }, LIFT_TICKS],
  [{ width: 70, half: "before", lift: 2 }, SQUASH_HOLD_TICKS],
  [{ width: 35, half: "before", lift: 2 }, SQUASH_HOLD_TICKS],
  [{ width: "edge", half: "before", lift: 2 }, SQUASH_HOLD_TICKS],
  [{ width: 35, half: "after", lift: 2 }, SQUASH_HOLD_TICKS],
  [{ width: 70, half: "after", lift: 2 }, SQUASH_HOLD_TICKS],
  [{ width: 100, half: "after", lift: 2 }, SQUASH_HOLD_TICKS],
  [{ width: 100, half: "after", lift: 1 }, DROP_TICKS],
];

/**
 * The frames of a transition, from the arm tuple before it to the one after.
 * With reduced motion it is the final frame alone. There is always at least
 * one step, and the last is the resting frame of the new state.
 *
 * A load, an eject and a disc change run a trip (R2-D2, R2-D3, `trip.ts`) with the arm at rest on every tick.
 * `origin` is the crate cover rect where a load's cover starts and an eject's ends (`crateCoverRect`); without
 * one the cover has nowhere to travel from and stays on the bay. `shelfShown` tells whether the shelf was showing when a
 * load starts (the platter was empty): a load that replaces another record has no shelf to dissolve and keeps
 * `shelf` 0 on every step.
 */
export function sequenceFor(
  kind: Transition,
  from: ArmTuple,
  to: ArmTuple,
  reducedMotion = false,
  origin: Rect = bayCover,
  shelfShown = true,
): MotionStep[] {
  // The record is on the platter in the new state of every transition but an eject, which leaves the shelf whole.
  const final: MotionStep = { arm: to, away: kind === "eject", shelf: kind === "eject" ? 16 : 0, squash: null, trip: null };
  if (reducedMotion) return [final];

  const armOf = (frames: ArmTuple[], away: boolean): MotionStep[] =>
    frames.map((frame) => ({ arm: frame, away, shelf: 0, squash: null, trip: null }));
  // A trip, a side or a disc change: the arm goes back to rest first and stays there while the record
  // changes, then goes where the new state wants it (nowhere, for the cued state it ends in).
  const rest = armTuple("cued", null);
  const armBack = (away: boolean): MotionStep[] => armOf(armPath(from, rest), away);
  const armOnward = armOf(armPath(rest, to), false);
  // The record flips in place with the arm at rest: raised, squashed to the edge, widened showing the
  // other side and lowered, one step a tick (R2-D8, measured from `58-flip.gif` in 5.68k).
  const flipSteps = (): MotionStep[] =>
    FLIP_LOOKS.flatMap(([squash, ticks]) =>
      Array.from({ length: ticks }, (): MotionStep => ({ arm: rest, away: false, shelf: 0, squash, trip: null })),
    );
  // The trip's ticks, the arm at rest; the record is off the platter exactly while the trip's disc is away.
  const tripSteps = (ticks: Trip[], shelf = true): MotionStep[] =>
    ticks.map((trip) => ({ arm: rest, away: trip.away, shelf: shelf ? trip.shelf : 0, squash: null, trip }));

  let steps: MotionStep[];
  switch (kind) {
    case "load": {
      // Another record's arm goes back to rest with the platter already empty, as a load always did.
      const back = armBack(true);
      steps = [...back, ...tripSteps(loadTrip(origin), shelfShown), ...armOnward];
      // The load waits for its data on the last tick of the hold, where the cover sits on the bay.
      const hold = back.length + DIM_TICKS + COVER_TICKS + HOLD_TICKS - 1;
      steps[hold] = { ...steps[hold]!, wait: true };
      break;
    }
    case "eject":
      steps = [...armOf(armPath(from, to), false), ...tripSteps(ejectTrip(origin))];
      break;
    case "flip":
      steps = [...armBack(false), ...flipSteps(), ...armOnward];
      break;
    case "changeDisc":
      steps = [...armBack(false), ...tripSteps(changeDiscTrip()), ...armOnward];
      break;
    default:
      steps = armOf(armPath(from, to), false);
  }
  if (steps.length === 0) return [final];
  // The new state shows once the last flip step or trip tick has: it is a frame of its own.
  const last = steps[steps.length - 1]!;
  if (last.squash !== null || last.trip !== null) steps.push(final);
  else steps[steps.length - 1] = final;
  return steps;
}
