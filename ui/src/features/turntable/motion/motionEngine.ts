import type { Rect } from "../scene/layout";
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
import type { Trip } from "./trip";

/**
 * What waits until the data is there and the sleeve is back: the record changes, not the needle. A load is not
 * among them (R2-D2): it starts at once and waits for its data at the hold, with the cover on the bay.
 */
const HELD: ReadonlySet<Transition> = new Set(["flip", "changeDisc", "swing"]);

/** The transitions that put another side on the platter: the one that leaves stays drawn until it is out of view. */
const SWAPS: ReadonlySet<Transition> = new Set(["flip", "changeDisc"]);

/** The transitions that are trips (R3-8): the cover, the dither and the disc go to or from the sleeve. */
const TRIPS: ReadonlySet<Transition> = new Set(["load", "eject", "changeDisc"]);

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
  /**
   * The record is off the platter: no record is on it (idle), or a trip's disc is away. The scene hides the seated
   * record's layers then. Copied from the sequence's step on every tick.
   */
  away: boolean;
  /**
   * The squashed, raised record of a same-disc flip (R2-D8): the width it keeps, which side's rings it
   * shows and how far it is raised, copied from the sequence's step on every tick. Null at the start and
   * outside a flip, so a replaced flip leaves nothing behind. The step is shared and never changed.
   */
  squash: Squash | null;
  /**
   * The tick of a load, an eject or a disc change (R2-D2, R2-D3): the dither, the moving cover, the disc in
   * flight and what the scene hides, copied from the sequence's step on every tick. Null at the start and outside
   * a trip, so a replaced trip leaves nothing behind. The step is shared and never changed.
   */
  trip: Trip | null;
  /** The side that is leaving is still drawn: the new side's rings wait until the record is out of view. */
  outgoing: boolean;
  /**
   * The shelf panel's level (R3-3, R5-9: 11 and up draw it whole, below 11 hides it whole): copied from the sequence's step on every tick of a
   * sequence (the hiding of a load, the return of an eject, whose final step is already 16) and, outside one, 16 with
   * no record on the platter and 0 with one. The panel stage writes it in the same draw as the overlay.
   */
  shelf: number;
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
    away: true,
    squash: null,
    trip: null,
    outgoing: false,
    shadowLift: false,
    shelf: 16,
  };

  private readonly listeners = new Set<() => void>();
  private readonly busyListeners = new Set<() => void>();
  private readonly trippingListeners = new Set<() => void>();
  private busy = false;
  private tripping = false;
  /** A transition that has not started: its data or the sleeve is not ready, and the arm it starts from. */
  private held: { kind: Transition; before: ArmTuple } | null = null;
  private snapshot: TurntableSnapshot = IDLE;
  private seen = false;
  private at = 0;
  private sideDurationMs: number | null = null;
  private spin: Spin = { speed: 0, phase: 0, turn: 0 };
  private sequence: {
    kind: Transition;
    steps: MotionStep[];
    start: number;
    incoming: number;
    /** The step that waits for the data (a load's last hold tick), or -1. */
    waitAt: number;
    /** The first step whose record is on the platter again, or -1. */
    landedAt: number;
    /** What the sequence was planned from, to plan its tail again when the load's data has arrived. */
    before: ArmTuple;
    origin: Rect | undefined;
    /** The shelf was showing when the load began (the platter was empty), so it has a shelf to dissolve. */
    shelfShown: boolean;
    /** The tail has been planned again, which happens on the first tick after the hold: the load has left it for good. */
    replanned: boolean;
  } | null = null;
  /** The record's data is there and the sleeve is back, as of the last update. */
  private ready = true;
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

  /**
   * Whether a load, an eject or a disc change runs, or a disc change is held for its data (R3-8). Not `busy`: that is
   * also true for a drop, a lift, a flip and a swing, and the Drop key is only unavailable during a trip.
   */
  readonly trippingState = {
    get: (): boolean => this.tripping,
    subscribe: (listener: () => void): (() => void) => {
      this.trippingListeners.add(listener);
      return () => this.trippingListeners.delete(listener);
    },
  };

  private syncBusy(): void {
    const busy = this.sequence !== null || this.held !== null;
    const tripping =
      (this.sequence !== null && TRIPS.has(this.sequence.kind)) || (this.held !== null && this.held.kind === "changeDisc");
    const [busyChanged, trippingChanged] = [busy !== this.busy, tripping !== this.tripping];
    this.busy = busy;
    this.tripping = tripping;
    if (busyChanged) this.busyListeners.forEach((listener) => listener());
    if (trippingChanged) this.trippingListeners.forEach((listener) => listener());
  }

  /**
   * Takes the new turntable state (and the reduced-motion choice) and starts what it needs.
   * A flip, a disc change or a swing starts only once `ready` (the record's data is there
   * and the sleeve is back in the bay); until then it is held. A load starts at once and
   * waits for `ready` at its hold. `origin` is the crate cover rect, where a load's cover
   * starts and an eject's ends.
   */
  update(state: TurntableViewState, reducedMotion: boolean, ready = true, origin?: Rect): void {
    const now = this.scheduler.now();
    this.ready = ready;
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
    const wasEmpty = this.snapshot.phase === "idle";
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
      // that never reached the platter, nor of a load that has not landed yet. A held one starts
      // as soon as it is ready.
      const wasHeld = this.held;
      const unlanded = kind === "eject" && this.unlanded(now);
      if (kind !== null) this.held = null;
      const pending =
        unlanded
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
        const steps = sequenceFor(pending.kind, pending.before, to, false, origin, wasEmpty);
        this.sequence = {
          kind: pending.kind,
          steps,
          start: now,
          incoming: incomingAt(pending.kind, steps),
          waitAt: steps.findIndex((step) => step.wait === true),
          landedAt: steps.findIndex((step) => step.trip !== null && !step.trip.away),
          before: pending.before,
          origin,
          shelfShown: wasEmpty,
          replanned: false,
        };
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

  /**
   * The step the sequence shows at `now`: a tick every `FRAME_MS`, except that a load that is not ready stays
   * on its last hold tick (its clock stands still there) and goes on from the first tick it is ready. Once it has left
   * the hold (`replanned`) it never goes back to it, whatever `ready` says: the sides can arrive after the longest wait.
   */
  private stepAt(sequence: NonNullable<MotionEngine["sequence"]>, now: number): number {
    const index = Math.max(0, Math.floor((now - sequence.start) / FRAME_MS));
    if (sequence.waitAt < 0 || this.ready || sequence.replanned || index <= sequence.waitAt) return index;
    sequence.start = now - (sequence.waitAt + 1) * FRAME_MS;
    return sequence.waitAt;
  }

  /**
   * A load starts before the record's sides are known, so where its arm ends (the groove of the progress) was
   * not known when it was planned: once it leaves its hold, with the data in, its tail is planned again. The
   * ticks up to and including the trip do not depend on it, so the step being shown does not change.
   */
  private replan(sequence: NonNullable<MotionEngine["sequence"]>, now: number): void {
    sequence.replanned = true;
    const to = armTuple(this.snapshot.phase, this.progress(now));
    sequence.steps = sequenceFor(sequence.kind, sequence.before, to, false, sequence.origin, sequence.shelfShown);
  }

  /** A load is running and its record has not yet come back onto the platter: an eject has nothing to take off. */
  private unlanded(now: number): boolean {
    const sequence = this.sequence;
    if (sequence === null || sequence.kind !== "load") return false;
    return sequence.landedAt < 0 || this.stepAt(sequence, now) < sequence.landedAt;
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
    // A frame carries the time it began, which can be before a state change was drawn: the clock never goes back.
    this.render(Math.max(now, this.last));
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
      const index = this.stepAt(this.sequence, now);
      if (this.sequence.waitAt >= 0 && !this.sequence.replanned && index > this.sequence.waitAt) this.replan(this.sequence, now);
      step = this.sequence.steps[index] ?? null;
      outgoing = step !== null && index < this.sequence.incoming;
      if (step === null) this.sequence = null;
    }

    const frame = this.frame;
    frame.arm = step?.arm ?? this.held?.before ?? armTuple(phase, this.progress(now));
    frame.away = step?.away ?? phase === "idle";
    frame.squash = step?.squash ?? null;
    frame.trip = step?.trip ?? null;
    frame.outgoing = outgoing;
    frame.shelf = step?.shelf ?? (phase === "idle" ? 16 : 0);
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
