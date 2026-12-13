import { renderHook } from "@testing-library/react";
import { fourSides, snapshot, sides } from "../testFixtures";
import type { TurntableSnapshot, TurntableViewState } from "../turntableState";
import {
  DISC_STEPS_PER_TURN,
  LIFT_STEPS,
  REST_POSE,
  RUNOUT_POSE,
  SHADOW_CYCLE_STEPS,
  armTuple,
  discStep,
  groovePose,
  labelAngle,
  shadowLifted,
} from "./frames";
import { MotionEngine } from "./motionEngine";
import type { Spin } from "./spin";
import { useMotion, type MotionFrame, type Scheduler } from "./useMotion";

/** A clock and a frame loop that the test turns by hand. */
class FakeScheduler implements Scheduler {
  time = 0;
  private callbacks = new Map<number, (now: number) => void>();
  private ids = 0;

  now = () => this.time;
  request = (callback: (now: number) => void) => {
    this.ids += 1;
    this.callbacks.set(this.ids, callback);
    return this.ids;
  };
  cancel = (handle: number) => {
    this.callbacks.delete(handle);
  };

  get pending() {
    return this.callbacks.size;
  }

  /** Runs frames of 16 ms until `ms` have passed or the loop stops. */
  advance(ms: number, onFrame: () => void = () => {}) {
    let left = ms;
    while (left > 0 && this.pending > 0) {
      const dt = Math.min(16, left);
      left -= dt;
      this.time += dt;
      const [id, callback] = [...this.callbacks][0]!;
      this.callbacks.delete(id);
      callback(this.time);
      onFrame();
    }
    if (left > 0) this.time += left;
  }
}

const record = (over: Partial<TurntableSnapshot>, at = 0): TurntableViewState => ({
  kind: "record",
  snapshot: snapshot(over),
  at,
  sides,
  notice: null,
});
const idle: TurntableViewState = { kind: "idle", notice: null };
const cued = record({ phase: "cued", track: null, track_ms: null, side_ms: null });
const playing = (sideMs = 450_000, at = 0) => record({ phase: "playing", side_ms: sideMs }, at);
const needleUp = record({ phase: "needle_up", side_ms: 450_000 });

function mount(initial: TurntableViewState, reducedMotion = false) {
  const scheduler = new FakeScheduler();
  const hook = renderHook(
    ({ state, reduced }) => useMotion(state, { reducedMotion: reduced, scheduler }),
    { initialProps: { state: initial, reduced: reducedMotion } },
  );
  return { scheduler, ...hook };
}

describe("useMotion", () => {
  it("rests without a loop on an empty platter", () => {
    const { scheduler, result } = mount(idle);

    expect(scheduler.pending).toBe(0);
    expect(result.current.frame.arm).toEqual(armTuple("idle", null));
    expect(result.current.frame.slide).toBe(1);
  });

  it("runs a loop while the record plays and spins the platter up in 0.7 s", () => {
    const { scheduler, result } = mount(playing());

    expect(scheduler.pending).toBe(1);
    scheduler.advance(350);
    expect(result.current.frame.speed).toBeCloseTo(0.5, 1);
    scheduler.advance(1000);
    expect(result.current.frame.speed).toBe(1);
    expect(result.current.frame.phase).toBeGreaterThan(0);
    expect(result.current.frame.labelAngle).toBe(labelAngle(result.current.frame.phase));
    expect(scheduler.pending).toBe(1);
  });

  it("while playing the label angle written to the frame takes 24 values in a turn and changes only on a step", () => {
    const { scheduler, result } = mount(playing());
    scheduler.advance(1000);
    expect(result.current.frame.speed).toBe(1);

    // One turn at full speed is 1.8 s of 16 ms frames (about 60 Hz).
    const angles: number[] = [];
    scheduler.advance(1800, () => angles.push(result.current.frame.labelAngle));

    expect(angles.length).toBeGreaterThan(100);
    expect(new Set(angles).size).toBe(24);
    for (const angle of new Set(angles)) expect(angle % 15, `${angle} degrees`).toBe(0);
    // Between two frames the angle either stays or moves to the next step, never by a fraction of one.
    const changes = angles.filter((angle, index) => index > 0 && angle !== angles[index - 1]);
    expect(changes.length).toBeGreaterThanOrEqual(23);
    expect(changes.length).toBeLessThanOrEqual(25);
  });

  it("writes frames without re-rendering and tells subscribers", () => {
    let renders = 0;
    const scheduler = new FakeScheduler();
    const { result } = renderHook(() => {
      renders += 1;
      return useMotion(playing(), { reducedMotion: false, scheduler });
    });
    const baseline = renders;
    let heard = 0;
    result.current.subscribe(() => (heard += 1));

    scheduler.advance(1600);

    expect(heard).toBe(100);
    expect(renders).toBe(baseline);
  });

  it("takes progress from estimatePosition on the same clock", () => {
    const { scheduler, result } = mount(playing(450_000, 0));
    scheduler.advance(16);
    expect(result.current.frame.arm.pose).toBe(16);

    scheduler.time = 450_000;
    scheduler.advance(16);

    expect(result.current.frame.arm).toEqual(armTuple("playing", 1));
  });

  it("drops the needle with the lever going down on the last frame and no shadow level to change", () => {
    const { scheduler, result, rerender } = mount(cued);
    expect(result.current.frame.arm).toEqual(armTuple("cued", null));

    rerender({ state: playing(0, scheduler.time), reduced: false });
    const levers: string[] = [];
    scheduler.advance(2000, () => {
      const { lever } = result.current.frame.arm;
      if (levers.at(-1) !== lever) levers.push(lever);
    });

    expect(levers).toEqual(["up", "down"]);
    expect(result.current.frame.arm).toEqual(armTuple("playing", 0));
    expect(Object.keys(result.current.frame.arm).sort()).toEqual(["lever", "lifted", "light", "pose"]);
  });

  it("lifts the needle in place", () => {
    const { scheduler, result, rerender } = mount(playing());
    scheduler.advance(1000);

    rerender({ state: needleUp, reduced: false });
    scheduler.advance(2000);

    expect(result.current.frame.arm).toEqual(armTuple("needle_up", 0.5));
    expect(result.current.frame.speed).toBe(0);
  });

  it("slides the record out on eject, spins down in 0.9 s and then stops the loop", () => {
    const { scheduler, result, rerender } = mount(playing());
    scheduler.advance(1000);

    rerender({ state: idle, reduced: false });
    scheduler.advance(300);
    expect(result.current.frame.speed).toBeGreaterThan(0);
    scheduler.advance(3000);

    expect(result.current.frame.slide).toBe(1);
    expect(result.current.frame.speed).toBe(0);
    expect(result.current.frame.arm).toEqual(armTuple("idle", null));
    expect(scheduler.pending).toBe(0);
  });

  it("goes to the runout pose when the record runs out", () => {
    const { scheduler, result, rerender } = mount(playing());
    scheduler.advance(1000);

    rerender({ state: record({ phase: "runout", side_ms: 900_000 }), reduced: false });
    scheduler.advance(2000);

    expect(result.current.frame.arm).toEqual({ pose: RUNOUT_POSE, lifted: false, lever: "down", light: "off" });
  });

  it("stops the loop when the component unmounts", () => {
    const { scheduler, unmount } = mount(playing());
    expect(scheduler.pending).toBe(1);

    unmount();

    expect(scheduler.pending).toBe(0);
  });
});

describe("useMotion with reduced motion", () => {
  it("shows the final frame of a playing record with no loop and a still label", () => {
    const { scheduler, result } = mount(playing(), true);

    expect(scheduler.pending).toBe(0);
    expect(result.current.frame.arm).toEqual(armTuple("playing", 0.5));
    expect(result.current.frame.speed).toBe(0);
    expect(result.current.frame.labelAngle).toBe(0);
  });

  it("jumps to the final tuple of each new state at once", () => {
    const { scheduler, result, rerender } = mount(cued, true);
    expect(result.current.frame.arm.pose).toBe(REST_POSE);

    rerender({ state: playing(0, 0), reduced: true });
    expect(result.current.frame.arm).toEqual(armTuple("playing", 0));
    rerender({ state: needleUp, reduced: true });
    expect(result.current.frame.arm).toEqual(armTuple("needle_up", 0.5));
    rerender({ state: idle, reduced: true });
    expect(result.current.frame.slide).toBe(1);

    expect(scheduler.pending).toBe(0);
  });

  it("stops a running loop when reduced motion is switched on", () => {
    const { scheduler, result, rerender } = mount(playing());
    scheduler.advance(1000);
    expect(scheduler.pending).toBe(1);

    rerender({ state: playing(), reduced: true });

    expect(scheduler.pending).toBe(0);
    expect(result.current.frame.labelAngle).toBe(0);
  });

  it("follows the system setting when no override is given", () => {
    const query = {
      matches: true,
      addEventListener: () => {},
      removeEventListener: () => {},
    };
    vi.stubGlobal("matchMedia", () => query);
    window.matchMedia = (() => query) as unknown as typeof window.matchMedia;
    const scheduler = new FakeScheduler();

    renderHook(() => useMotion(playing(), { scheduler }));

    expect(scheduler.pending).toBe(0);
    vi.unstubAllGlobals();
    // @ts-expect-error the test removes its own stub
    delete window.matchMedia;
  });

  it("never writes to the state it reads", () => {
    const state = Object.freeze({ ...playing(), snapshot: Object.freeze(snapshot()) });
    const { scheduler, result } = mount(state as TurntableViewState);

    scheduler.advance(500);

    expect(result.current.frame.speed).toBeGreaterThan(0);
  });
});

describe("useMotion holds a load, a flip and a swing until it is ready (G3 F7, D3)", () => {
  function mountReady(initial: TurntableViewState) {
    const scheduler = new FakeScheduler();
    const hook = renderHook(
      ({ state, ready }) => useMotion(state, { reducedMotion: false, scheduler, ready }),
      { initialProps: { state: initial, ready: true } },
    );
    return { scheduler, ...hook };
  }

  it("load waits for its data: the record stays out of the platter until ready, then slides in from the bay", () => {
    const { scheduler, result, rerender } = mountReady(idle);

    rerender({ state: cued, ready: false });
    scheduler.advance(1000);
    expect(result.current.frame.slide).toBe(1);
    expect(result.current.busy.get()).toBe(true);

    rerender({ state: cued, ready: true });
    const first = result.current.frame.slide;
    expect(first).toBeLessThan(1);
    expect(first).toBeGreaterThan(0.5);
    scheduler.advance(2000);
    expect(result.current.frame.slide).toBe(0);
    expect(result.current.busy.get()).toBe(false);
  });

  it("a side change waits for the sleeve to be back, then runs from the arm where it was", () => {
    const { scheduler, result, rerender } = mountReady(needleUp);
    const from = result.current.frame.arm;

    rerender({ state: record({ phase: "cued", side: 1, track: null, track_ms: null, side_ms: null }), ready: false });
    scheduler.advance(1000);
    expect(result.current.frame.arm).toEqual(from);
    expect(result.current.frame.flip).toBeNull();

    rerender({ state: record({ phase: "cued", side: 1, track: null, track_ms: null, side_ms: null }), ready: true });
    const flips: number[] = [];
    scheduler.advance(3000, () => {
      const { flip } = result.current.frame;
      if (flip !== null && flips.at(-1) !== flip) flips.push(flip);
    });
    expect(flips).toEqual([0, 1, 2, 3, 4, 5]);
    expect(result.current.frame.arm).toEqual(armTuple("cued", null));
  });

  it("an eject while a load is held never shows the record: it was never on the platter", () => {
    const { scheduler, result, rerender } = mountReady(idle);
    rerender({ state: cued, ready: false });

    rerender({ state: idle, ready: false });
    scheduler.advance(200);

    expect(result.current.frame.slide).toBe(1);
    expect(result.current.busy.get()).toBe(false);
  });

  it("tells when it is busy and when it settles, once each", () => {
    const { scheduler, result, rerender } = mountReady(playing());
    scheduler.advance(1000);
    const heard: boolean[] = [];
    result.current.busy.subscribe(() => heard.push(result.current.busy.get()));

    rerender({ state: idle, ready: true });
    scheduler.advance(3000);

    expect(heard).toEqual([true, false]);
    expect(result.current.frame.slide).toBe(1);
  });

  it("the shelf can show once an eject has finished: busy only while its sequence plays", () => {
    const { scheduler, result, rerender } = mountReady(cued);
    expect(result.current.busy.get()).toBe(false);

    rerender({ state: idle, ready: true });
    expect(result.current.busy.get()).toBe(true);
    scheduler.advance(3000);
    expect(result.current.busy.get()).toBe(false);
  });
});

describe("useMotion keeps the outgoing side on the platter until the record leaves view (G3 D3)", () => {
  const onSide = (side: number, phase: "needle_up" | "cued" = "cued"): TurntableViewState => ({
    kind: "record",
    snapshot: snapshot({ phase, side, track: null, track_ms: null, side_ms: null }),
    at: 0,
    sides: fourSides,
    notice: null,
  });

  function mountSides(initial: TurntableViewState) {
    const scheduler = new FakeScheduler();
    const hook = renderHook(
      ({ state, ready }) => useMotion(state, { reducedMotion: false, scheduler, ready }),
      { initialProps: { state: initial, ready: true } },
    );
    return { scheduler, ...hook };
  }

  it("during a flip the outgoing rings stay until the flip frames start", () => {
    const { scheduler, result, rerender } = mountSides(onSide(0, "needle_up"));
    expect(result.current.frame.outgoing).toBe(false);

    rerender({ state: onSide(1), ready: false });
    scheduler.advance(1000);
    expect(result.current.frame.outgoing).toBe(true);

    rerender({ state: onSide(1), ready: true });
    const wrong: string[] = [];
    let flipping = false;
    scheduler.advance(3000, () => {
      const { flip, outgoing } = result.current.frame;
      flipping ||= flip !== null;
      if (outgoing === flipping) wrong.push(`flip ${flip} outgoing ${outgoing}`);
    });
    expect(wrong).toEqual([]);
    expect(flipping).toBe(true);
    expect(result.current.frame.outgoing).toBe(false);
  });

  it("during a disc change the outgoing rings stay through the eject slide and the incoming rings are drawn from the first load step", () => {
    const { scheduler, result, rerender } = mountSides(onSide(0, "needle_up"));

    rerender({ state: onSide(2), ready: false });
    scheduler.advance(1000);
    expect(result.current.frame.outgoing).toBe(true);

    rerender({ state: onSide(2), ready: true });
    const wrong: string[] = [];
    let gone = false;
    let loading = false;
    scheduler.advance(4000, () => {
      const { slide, outgoing } = result.current.frame;
      if (slide >= 1) gone = true;
      else if (gone) loading = true;
      if (outgoing === (gone && slide < 1)) wrong.push(`slide ${slide} outgoing ${outgoing}`);
    });
    expect(wrong).toEqual([]);
    expect(loading).toBe(true);
    expect(result.current.frame.outgoing).toBe(false);
  });

  it("never marks the other transitions outgoing", () => {
    const { scheduler, result, rerender } = mountSides(idle);
    rerender({ state: onSide(0), ready: false });
    expect(result.current.frame.outgoing).toBe(false);
    rerender({ state: onSide(0), ready: true });
    scheduler.advance(2000, () => expect(result.current.frame.outgoing).toBe(false));
  });
});

describe("useMotion floats the arm's shadow while a side plays (R2-D6)", () => {
  const TURN_MS = 1800;
  const onSide = (side: number, phase: "playing" | "cued" = "playing"): TurntableViewState => ({
    kind: "record",
    snapshot:
      phase === "playing"
        ? snapshot({ phase, side, side_ms: 100_000 })
        : snapshot({ phase, side, track: null, track_ms: null, side_ms: null }),
    at: 0,
    sides: fourSides,
    notice: null,
  });
  const runout = record({ phase: "runout", side_ms: 900_000 });

  function mountFloat(initial: TurntableViewState) {
    const scheduler = new FakeScheduler();
    const hook = renderHook(
      ({ state, ready, reduced }) => useMotion(state, { reducedMotion: reduced, scheduler, ready }),
      { initialProps: { state: initial, ready: true, reduced: false } },
    );
    return { scheduler, ...hook };
  }

  /** The platter's step counted from a start, wraps included, from the phase each frame carries. */
  function stepCounter(frame: MotionFrame, start: number) {
    let [turns, last] = [0, frame.phase];
    return (): number => {
      if (frame.phase < last) turns += 1;
      last = frame.phase;
      return start + turns * DISC_STEPS_PER_TURN + discStep(frame.phase);
    };
  }

  /**
   * Plays frame by frame until the shadow lifts, which it does on the first step of an odd turn: the
   * counter it returns then reads that step as 24 of the 48-step cycle and goes on from there.
   */
  function playUntilLifted({ scheduler, result }: ReturnType<typeof mountFloat>) {
    for (let i = 0; i < 600 && !result.current.frame.shadowLift; i++) scheduler.advance(16);
    expect(result.current.frame.shadowLift).toBe(true);
    return stepCounter(result.current.frame, DISC_STEPS_PER_TURN);
  }

  it("starts seated: the frame carries a shadow lift and it is false at start", () => {
    const { result } = mountFloat(playing());
    expect(result.current.frame.shadowLift).toBe(false);
  });

  it("lifts over 96 steps of a playing record: every lift lasts at least the measured steps and the lifts start at least 48 steps apart", () => {
    const mounted = mountFloat(playing());
    const { scheduler, result } = mounted;
    const count = stepCounter(result.current.frame, 0);
    const runs: { start: number; steps: Set<number>; ended: boolean }[] = [];
    let open: (typeof runs)[number] | null = null;
    scheduler.advance(11_000, () => {
      const step = count();
      if (result.current.frame.shadowLift) {
        if (open === null) runs.push((open = { start: step, steps: new Set(), ended: false }));
        open.steps.add(step);
      } else if (open !== null) {
        open.ended = true;
        open = null;
      }
    });

    const whole = runs.filter((run) => run.ended);
    expect(whole.length).toBeGreaterThanOrEqual(2);
    for (const run of whole) expect(run.steps.size).toBeGreaterThanOrEqual(LIFT_STEPS.length);
    runs.forEach((run, i) => i > 0 && expect(run.start - runs[i - 1]!.start).toBeGreaterThanOrEqual(SHADOW_CYCLE_STEPS));
    // A lift fills a whole turn of the platter and the next turn is seated: the first one starts on the second turn.
    expect(runs[0]!.start).toBeGreaterThanOrEqual(DISC_STEPS_PER_TURN);
  });

  it("is phased on the disc step clock: it starts and ends on a change of the disc step, never between steps", () => {
    const { scheduler, result } = mountFloat(playing());
    const count = stepCounter(result.current.frame, 0);
    let [previous, previousStep, changes] = [result.current.frame.shadowLift, count(), 0];
    scheduler.advance(11_000, () => {
      const [lifted, step] = [result.current.frame.shadowLift, count()];
      if (lifted !== previous) {
        changes += 1;
        expect(step, "the lift changed within one disc step").not.toBe(previousStep);
      }
      [previous, previousStep] = [lifted, step];
    });
    expect(changes).toBeGreaterThanOrEqual(3);
  });

  it("the stylus pose never changes because of the float: only the shadow frame differs, over three turns", () => {
    const { scheduler, result } = mountFloat(playing(450_000, 0));
    scheduler.advance(1000);
    let [lifted, seated] = [0, 0];
    scheduler.advance(3 * TURN_MS + 200, () => {
      const { arm, shadowLift } = result.current.frame;
      expect(arm.pose).toBe(groovePose((450_000 + scheduler.time) / 900_000));
      expect(arm).toEqual({ ...armTuple("playing", 0.5), pose: arm.pose });
      expect(arm.lifted).toBe(false);
      if (shadowLift) lifted += 1;
      else seated += 1;
    });
    expect(lifted).toBeGreaterThan(50);
    expect(seated).toBeGreaterThan(50);
  });

  it("no lift when the needle is up, cued, at runout or idle, whatever step the platter stopped on", () => {
    const targets: [string, TurntableViewState][] = [
      ["needle up", needleUp],
      ["runout", runout],
      ["cued", cued],
      ["idle", idle],
    ];
    for (const [name, state] of targets) {
      const mounted = mountFloat(playing());
      const count = playUntilLifted(mounted);
      const { scheduler, result, rerender } = mounted;
      rerender({ state, ready: true, reduced: false });
      let [lifts, turning] = [0, 0];
      scheduler.advance(4000, () => {
        if (result.current.frame.shadowLift) lifts += 1;
        // The platter is still on lifted steps for a while after the phase changed: the rule has teeth only then.
        if (result.current.frame.speed > 0 && count() % SHADOW_CYCLE_STEPS >= DISC_STEPS_PER_TURN) turning += 1;
      });
      expect([name, lifts]).toEqual([name, 0]);
      expect(turning, `${name}: the platter turned on a lifted step`).toBeGreaterThan(0);
      expect(result.current.frame.shadowLift).toBe(false);
    }
  });

  it("no lift during a sequence: eject, lift, swing, flip, change disc, and the drop and the load that follow a stop on a lifted step", () => {
    const sequences: [string, TurntableViewState, boolean][] = [
      ["eject", idle, false],
      ["lift", needleUp, false],
      ["swing", cued, false],
      ["flip", onSide(1), true],
      ["change disc", onSide(2), true],
    ];
    for (const [name, to, platterTurns] of sequences) {
      const mounted = mountFloat(onSide(0));
      const count = playUntilLifted(mounted);
      const { scheduler, result, rerender } = mounted;
      rerender({ state: to, ready: true, reduced: false });
      let [lifts, busyFrames, wouldFloat] = [0, 0, 0];
      scheduler.advance(5000, () => {
        const busy = result.current.busy.get();
        const onLiftedStep = count() % SHADOW_CYCLE_STEPS >= DISC_STEPS_PER_TURN;
        if (busy) busyFrames += 1;
        if (busy && onLiftedStep && result.current.frame.speed > 0) wouldFloat += 1;
        if (busy && result.current.frame.shadowLift) lifts += 1;
      });
      expect([name, lifts]).toEqual([name, 0]);
      expect(busyFrames, `${name} ran a sequence`).toBeGreaterThan(5);
      // A flip and a disc change start with the platter turning at full speed on a lifted step: the float is the only thing that could show.
      if (platterTurns) expect(wouldFloat, `${name}: the platter turned on a lifted step`).toBeGreaterThan(0);
    }

    // The drop and the load come after a stop, on the step where the platter stopped, which stays lifted.
    for (const name of ["drop", "load"]) {
      const mounted = mountFloat(playing());
      const count = playUntilLifted(mounted);
      const { scheduler, result, rerender } = mounted;
      rerender({ state: name === "drop" ? needleUp : idle, ready: true, reduced: false });
      scheduler.advance(4000);
      expect(result.current.frame.speed).toBe(0);
      rerender({ state: playing(450_000, scheduler.time), ready: true, reduced: false });
      let [lifts, wouldFloat] = [0, 0];
      scheduler.advance(1500, () => {
        const frame = result.current.frame;
        if (result.current.busy.get() && frame.speed > 0 && count() % SHADOW_CYCLE_STEPS >= DISC_STEPS_PER_TURN) wouldFloat += 1;
        if (result.current.busy.get() && frame.shadowLift) lifts += 1;
      });
      expect([name, lifts]).toEqual([name, 0]);
      expect(wouldFloat, `${name}: the platter turned on a lifted step`).toBeGreaterThan(0);
    }
  });

  it("no lift while a transition is held, with the platter turning on a lifted step", () => {
    const mounted = mountFloat(onSide(0));
    const count = playUntilLifted(mounted);
    const { scheduler, result, rerender } = mounted;

    rerender({ state: onSide(1), ready: false, reduced: false });
    expect(result.current.busy.get()).toBe(true);
    let [lifts, wouldFloat] = [0, 0];
    scheduler.advance(1500, () => {
      if (result.current.frame.shadowLift) lifts += 1;
      if (result.current.frame.speed > 0 && count() % SHADOW_CYCLE_STEPS >= DISC_STEPS_PER_TURN) wouldFloat += 1;
    });
    expect(lifts).toBe(0);
    expect(wouldFloat).toBeGreaterThan(0);
  });

  it("no lift under reduced motion: not from the start, and not the moment it is switched on", () => {
    const still = mountFloat(playing());
    expect(still.result.current.frame.shadowLift).toBe(false);
    still.rerender({ state: playing(), ready: true, reduced: true });
    still.scheduler.advance(8000);
    expect(still.result.current.frame.shadowLift).toBe(false);

    const reduced = mountFloat(playing());
    reduced.rerender({ state: playing(), ready: true, reduced: true });
    reduced.scheduler.advance(8000);
    expect(reduced.result.current.frame.shadowLift).toBe(false);

    const mounted = mountFloat(playing());
    playUntilLifted(mounted);
    mounted.rerender({ state: playing(), ready: true, reduced: true });
    expect(mounted.result.current.frame.shadowLift).toBe(false);
  });

  it("no lift while the platter is still (speed 0), on a step the platter stopped on", () => {
    const engine = new MotionEngine(new FakeScheduler());
    // Playing, no sequence and nothing held, with the platter at rest on the middle of a lifted turn.
    (engine as unknown as { spin: Spin }).spin = { speed: 0, phase: 0.75, turn: 1 };
    expect(shadowLifted(1, discStep(0.75))).toBe(true);

    engine.update(playing(), false);

    expect(engine.frame.speed).toBe(0);
    expect(engine.frame.shadowLift).toBe(false);
    engine.dispose();
  });
});
