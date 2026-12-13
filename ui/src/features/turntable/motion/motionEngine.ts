import {
  currentSide,
  estimatePosition,
  sideProgress,
  type TurntableSnapshot,
  type TurntableViewState,
} from "../turntableState";
import {
  DISC_STEPS_PER_TURN,
  armTuple,
  discStep,
  labelAngle,
  sheenIndex,
  shadowLifted,
  shadowLiftStarts,
  strobeIndex,
  type ArmTuple,
} from "./frames";
import { stepSpin, targetSpeed, type Spin } from "./spin";
import {
  FRAME_MS,
  incomingAt,
  sequenceFor,
  transitionFor,
  type MotionStep,
  type Squash,
  type Transition,
} from "./transitions";

/** What waits until the data is there and the sleeve is back: the record changes, not the needle. */
const HELD: ReadonlySet<Transition> = new Set(["load", "flip", "changeDisc", "swing"]);

/** The transitions that put another side on the platter: the one that leaves stays drawn until it is out of view. */
const SWAPS: ReadonlySet<Transition> = new Set(["flip", "changeDisc"]);

/** The clock and the frame loop, injected so tests can drive time. */
export interface Scheduler {
  now(): number;
  request(callback: (now: number) => void): number;
  cancel(handle: number): void;
}

/** The browser's clock and `requestAnimationFrame`. */
export const browserScheduler: Scheduler = {
  now: () => performance.now(),
  request: (callback) => requestAnimationFrame(callback),
  cancel: (handle) => cancelAnimationFrame(handle),
};

/** Everything the scene draws at one instant. Mutated in place, never re-created. */
export interface MotionFrame {
  arm: ArmTuple;
  /** Platter angle in revolutions, within [0, 1). */
  phase: number;
  /** Fraction of full speed, 0 to 1. */
  speed: number;
  /** Rotation of the centre label in degrees. */
  labelAngle: number;
  strobe: number;
  sheen: number;
  /** How far the record is off the platter, 0 (seated) to 1 (out of the bay). */
  slide: number;
  /** Frame of the old `flip` sheet standing in for the record. Always null now (5.68r removes it). */
  flip: number | null;
  /**
   * The squashed, raised record of a same-disc flip (R2-D8): the width it keeps, which side's rings it
   * shows and how far it is raised, copied from the sequence's step on every tick. Null at the start and
   * outside a flip, so a replaced flip leaves nothing behind. The step is shared and never changed.
   */
  squash: Squash | null;
  /** The side that is leaving is still drawn: the new side's rings wait until the record is out of view. */
  outgoing: boolean;
  /**
   * The arm's shadow floats this frame (R2-D6): the seated arm over the stretched shadow, once in two
   * turns of the platter, on its step clock. The arm and its pose never change with it.
   */
  shadowLift: boolean;
}

const IDLE: TurntableSnapshot = {
  phase: "idle",
  album_id: null,
  side: null,
  track: null,
  track_ms: null,
  side_ms: null,
  fault: null,
  has_next_side: false,
  polling_suspended: false,
  volume: null,
};

const snapshotOf = (state: TurntableViewState): TurntableSnapshot =>
  state.kind === "record" ? state.snapshot : IDLE;

/**
 * Drives the scene: one frame loop that runs only while something moves,
 * writes into a single `MotionFrame` and tells subscribers, so nothing
 * re-renders per frame. Reads the turntable state, never writes it.
 */
export class MotionEngine {
  readonly frame: MotionFrame = {
    arm: armTuple("idle", null),
    phase: 0,
    speed: 0,
    labelAngle: 0,
    strobe: 0,
    sheen: 0,
    slide: 1,
    flip: null,
    squash: null,
    outgoing: false,
    shadowLift: false,
  };

  private readonly listeners = new Set<() => void>();
  private readonly busyListeners = new Set<() => void>();
  private busy = false;
  /** A transition that has not started: its data or the sleeve is not ready, and the arm it starts from. */
  private held: { kind: Transition; before: ArmTuple } | null = null;
  private snapshot: TurntableSnapshot = IDLE;
  private seen = false;
  private at = 0;
  private sideDurationMs: number | null = null;
  private spin: Spin = { speed: 0, phase: 0, turn: 0 };
  private sequence: { steps: MotionStep[]; start: number; incoming: number } | null = null;
  private handle: number | null = null;
  private last = 0;
  private reduced = false;
  /** The shadow is mid-lift: a lift runs the whole of its turn and is never joined part-way. */
  private floating = false;
  /** The disc step of the last frame (turn parity and step), to tell a step that has just begun. */
  private lastStep = -1;

  constructor(private readonly scheduler: Scheduler) {}

  /** Calls `listener` after every written frame; returns the unsubscribe. */
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  /** Whether a sequence plays or one waits to start: the shelf, for one, shows only once it is not. */
  readonly busyState = {
    get: (): boolean => this.busy,
    subscribe: (listener: () => void): (() => void) => {
      this.busyListeners.add(listener);
      return () => this.busyListeners.delete(listener);
    },
  };

  private syncBusy(): void {
    const busy = this.sequence !== null || this.held !== null;
    if (busy === this.busy) return;
    this.busy = busy;
    this.busyListeners.forEach((listener) => listener());
  }

  /**
   * Takes the new turntable state (and the reduced-motion choice) and starts what it needs.
   * A load, a flip, a disc change or a swing starts only once `ready` (the record's data
   * is there and the sleeve is back in the bay); until then it is held.
   */
  update(state: TurntableViewState, reducedMotion: boolean, ready = true): void {
    const now = this.scheduler.now();
    const next = snapshotOf(state);
    const changedReduced = reducedMotion !== this.reduced;
    this.reduced = reducedMotion;
    if (this.handle === null) this.last = now;

    const sides = state.kind === "record" ? state.sides : null;
    const kind =
      reducedMotion || !this.seen || changedReduced
        ? null
        : transitionFor(this.snapshot, next, (side) => sides?.sides[side]?.disc ?? null);
    const before = this.frame.arm;
    this.snapshot = next;
    this.seen = true;
    this.at = state.kind === "record" ? state.at : now;
    this.sideDurationMs =
      state.kind === "record" ? (currentSide(state.sides, next)?.duration_ms ?? null) : null;

    if (reducedMotion) {
      this.stop();
      this.sequence = null;
      this.held = null;
      this.spin = { speed: 0, phase: 0, turn: 0 };
    } else {
      // A new transition replaces one still held; an eject then has nothing to show of a record
      // that never reached the platter. A held one starts as soon as it is ready.
      const wasHeld = this.held;
      if (kind !== null) this.held = null;
      const pending =
        kind === "eject" && wasHeld?.kind === "load"
          ? null
          : kind !== null
            ? { kind, before: wasHeld?.before ?? before }
            : this.held;
      if (pending !== null && HELD.has(pending.kind) && !ready) {
        this.held = pending;
        this.sequence = null;
      } else if (pending !== null) {
        this.held = null;
        const to = armTuple(next.phase, this.progress(now));
        const steps = sequenceFor(pending.kind, pending.before, to);
        this.sequence = { steps, start: now, incoming: incomingAt(pending.kind, steps) };
      } else if (kind === "eject") {
        this.sequence = null;
      }
    }
    this.render(now);
  }

  /** Stops the loop. The engine can be updated again afterwards. */
  dispose(): void {
    this.stop();
  }

  private progress(now: number): number | null {
    if (this.sideDurationMs === null) return null;
    const position = estimatePosition(this.snapshot, this.at, now, this.sideDurationMs);
    return position === null ? null : sideProgress(position.sideMs, this.sideDurationMs);
  }

  private stop(): void {
    if (this.handle !== null) this.scheduler.cancel(this.handle);
    this.handle = null;
  }

  private tick = (now: number): void => {
    this.handle = null;
    this.render(now);
  };

  /** Writes the frame for `now`, tells the listeners, and keeps the loop going while something moves. */
  private render(now: number): void {
    const { phase } = this.snapshot;
    const target = this.reduced ? 0 : targetSpeed(phase);
    this.spin = stepSpin(this.spin, target, (now - this.last) / 1000);
    this.last = now;

    let step: MotionStep | null = null;
    let outgoing = this.held !== null && SWAPS.has(this.held.kind);
    if (this.sequence !== null) {
      const index = Math.max(0, Math.floor((now - this.sequence.start) / FRAME_MS));
      step = this.sequence.steps[index] ?? null;
      outgoing = step !== null && index < this.sequence.incoming;
      if (step === null) this.sequence = null;
    }

    const frame = this.frame;
    frame.arm = step?.arm ?? this.held?.before ?? armTuple(phase, this.progress(now));
    frame.slide = step?.slide ?? (phase === "idle" || this.held?.kind === "load" ? 1 : 0);
    frame.flip = step?.flip ?? null;
    frame.squash = step?.squash ?? null;
    frame.outgoing = outgoing;
    // The float belongs to a side that plays and nothing else: not while any sequence runs or waits
    // to start, not under reduced motion, and not while the platter is still, which would freeze it
    // on a lifted frame (the needle-up look has its own steady ground shadow, R2-D12). A lift begins
    // only on the step that starts it and runs to the end of its turn, so a lift that a sequence cut
    // short waits for the next one instead of being joined part-way.
    const discAt = discStep(this.spin.phase);
    const stepKey = this.spin.turn * DISC_STEPS_PER_TURN + discAt;
    const begins = stepKey !== this.lastStep && shadowLiftStarts(this.spin.turn, discAt);
    this.lastStep = stepKey;
    const free =
      phase === "playing" && this.sequence === null && this.held === null && !this.reduced && this.spin.speed > 0;
    this.floating = free && shadowLifted(this.spin.turn, discAt) && (this.floating || begins);
    frame.shadowLift = this.floating;
    frame.phase = this.spin.phase;
    frame.speed = this.spin.speed;
    frame.labelAngle = labelAngle(this.spin.phase);
    frame.strobe = strobeIndex(this.spin.phase);
    frame.sheen = sheenIndex(this.spin.phase);
    this.listeners.forEach((listener) => listener());

    const moving = this.sequence !== null || this.spin.speed > 0 || target > 0;
    if (moving && !this.reduced && this.handle === null) {
      this.handle = this.scheduler.request(this.tick);
    }
    this.syncBusy();
  }
}
