import { renderHook } from "@testing-library/react";
import { fourSides, snapshot, sides } from "../testFixtures";
import type { TurntableSnapshot, TurntableViewState } from "../turntableState";
import {
  DISC_STEPS_PER_TURN,
  LIFT_STEPS,
  REST_POSE,
  RUNOUT_POSE,
  SHADOW_CYCLE_STEPS,
  UP_FIRST,
  armTuple,
  discStep,
  groovePose,
  labelAngle,
  shadowFrame,
  shadowLifted,
} from "./frames";
import { bayCover, type Rect } from "../scene/layout";
import { MotionEngine } from "./motionEngine";
import { SPIN_DOWN_S, type Spin } from "./spin";
import {
  DROP_TICKS,
  FRAME_MS,
  LIFT_TICKS,
  NEEDLE_LOOK_TICKS,
  SQUASH_HOLD_TICKS,
  type Squash,
} from "./transitions";
import { COVER_TICKS, DIM_TICKS, HOLD_TICKS, changeDiscTrip, ejectTrip, loadTrip, type Trip } from "./trip";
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
    expect(result.current.frame.away).toBe(true);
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

  it("runs the eject's trip out, spins down in 0.9 s and then stops the loop", () => {
    const { scheduler, result, rerender } = mount(playing());
    scheduler.advance(1000);

    rerender({ state: idle, reduced: false });
    scheduler.advance(300);
    expect(result.current.frame.speed).toBeGreaterThan(0);
    // The arm's swing to rest and then the 47 ticks of the trip: about 4 s.
    scheduler.advance(5000);

    expect(result.current.frame.away).toBe(true);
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
    expect(result.current.frame.away).toBe(true);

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

  it("load waits for its data at the hold: the record stays out of the platter until ready, then the trip runs on and seats it", () => {
    const { scheduler, result, rerender } = mountReady(idle);

    rerender({ state: cued, ready: false });
    scheduler.advance(4000);
    expect(result.current.frame.away).toBe(true);
    expect(result.current.busy.get()).toBe(true);

    rerender({ state: cued, ready: true });
    // The wait is over: the record is out of the platter until it lands (a second and a half more).
    expect(result.current.frame.away).toBe(true);
    scheduler.advance(500);
    expect(result.current.frame.away).toBe(true);
    expect(result.current.busy.get()).toBe(true);
    scheduler.advance(4000);
    expect(result.current.frame.away).toBe(false);
    expect(result.current.busy.get()).toBe(false);
  });

  it("a load that has left its hold never goes back to it: not ready again, at any later tick, changes no tick of the trip", () => {
    const play = (dropAt: number | null) => {
      const { scheduler, result, rerender } = mountReady(idle);
      rerender({ state: cued, ready: true });
      const trips: (Trip | null)[] = [];
      for (let tick = 0; tick < 60; tick++) {
        // The sleeve pulled out and put back over and over, or the sides arriving after the longest wait.
        if (dropAt !== null && tick >= dropAt) rerender({ state: cued, ready: (tick - dropAt) % 4 === 3 });
        trips.push(result.current.frame.trip);
        scheduler.advance(FRAME_MS + 1e-3);
      }
      return { trips, busy: result.current.busy.get(), away: result.current.frame.away };
    };
    const whole = play(null);
    expect(whole.busy).toBe(false);

    const left = whole.trips.findIndex((trip) => trip !== null && trip.disc !== null);
    expect(left).toBeGreaterThan(0);
    for (const dropAt of [left, left + 5, left + 15, left + 22]) {
      const cut = play(dropAt);
      expect(cut.trips, `not ready from tick ${dropAt}`).toEqual(whole.trips);
      expect(cut.busy).toBe(false);
      expect(cut.away).toBe(false);
    }
  });

  it("different sides arriving in the middle of a trip replace the sides without sending it back to its hold or changing a tick (R4-5)", () => {
    const pressed = { kind: "record", snapshot: snapshot({ phase: "playing", side_ms: 450_000 }), at: 0, notice: null } as const;
    const pressedLater = (swapAt: number | null) => {
      const { scheduler, result, rerender } = mountReady(idle);
      rerender({ state: playing(), ready: true });
      // The arm is left out: where the groove is depends on the length of the side, which the new sides may change.
      const ticks: { trip: Trip | null; away: boolean }[] = [];
      for (let tick = 0; tick < 60; tick++) {
        // The record is pressed: the sides asked after the load are others than the ones asked with it, and the
        // record stays ready (it has its sides, only different ones).
        if (swapAt !== null && tick >= swapAt) rerender({ state: { ...pressed, sides: fourSides }, ready: true });
        const { trip, away } = result.current.frame;
        ticks.push({ trip, away });
        scheduler.advance(FRAME_MS + 1e-3);
      }
      return { ticks, busy: result.current.busy.get() };
    };
    const whole = pressedLater(null);
    expect(whole.busy).toBe(false);

    const left = whole.ticks.findIndex(({ trip }) => trip !== null && trip.disc !== null);
    expect(left).toBeGreaterThan(0);
    for (const swapAt of [1, left - 1, left, left + 5, left + 15, left + 22]) {
      const cut = pressedLater(swapAt);
      expect(cut.ticks, `different sides from tick ${swapAt}`).toEqual(whole.ticks);
      expect(cut.busy).toBe(false);
    }
  });

  it("a state that arrives just before a frame never draws a tick and then the one before it", () => {
    // A browser's frame carries the time the frame began, a little before the time a state change is drawn at.
    const { scheduler, result, rerender } = mountReady(idle);
    rerender({ state: cued, ready: true });
    const first = result.current.frame.trip;
    const seen: (Trip | null)[] = [first];
    result.current.subscribe(() => {
      if (seen[seen.length - 1] !== result.current.frame.trip) seen.push(result.current.frame.trip);
    });
    const [request] = [scheduler.request];
    let late: ((now: number) => void) | null = null;
    scheduler.request = (callback) => {
      late = callback;
      return request(callback);
    };
    scheduler.advance(16);

    scheduler.time = FRAME_MS + 1;
    rerender({ state: { ...cued }, ready: true });
    const second = result.current.frame.trip;
    expect(second).not.toBe(first);
    late!(FRAME_MS - 5);
    expect(seen).toEqual([first, second]);
    expect(result.current.frame.trip).toBe(second);
  });

  it("a side change waits for the sleeve to be back, then runs from the arm where it was", () => {
    const { scheduler, result, rerender } = mountReady(needleUp);
    const from = result.current.frame.arm;

    rerender({ state: record({ phase: "cued", side: 1, track: null, track_ms: null, side_ms: null }), ready: false });
    scheduler.advance(1000);
    expect(result.current.frame.arm).toEqual(from);
    expect(result.current.frame.squash).toBeNull();

    // The flip is the squash steps of the sequence: they are on the frame from the moment it starts, for
    // at least the measured 15 ticks (the arm going back and onward come on top), and then it settles.
    rerender({ state: record({ phase: "cued", side: 1, track: null, track_ms: null, side_ms: null }), ready: true });
    let [first, last, squashed] = [null as number | null, null as number | null, 0];
    scheduler.advance(3000, () => {
      if (result.current.frame.squash === null) return;
      first ??= scheduler.time;
      last = scheduler.time;
      squashed += 1;
    });
    expect(first).not.toBeNull();
    expect(last! - first!).toBeGreaterThanOrEqual(15 * FRAME_MS - 2 * 16);
    expect(squashed).toBeGreaterThan(0);
    expect(result.current.busy.get()).toBe(false);
    expect(result.current.frame.squash).toBeNull();
    expect(result.current.frame.arm).toEqual(armTuple("cued", null));
  });

  it("an eject while a load is held never shows the record: it was never on the platter", () => {
    const { scheduler, result, rerender } = mountReady(idle);
    rerender({ state: cued, ready: false });

    rerender({ state: idle, ready: false });
    scheduler.advance(200);

    expect(result.current.frame.away).toBe(true);
    expect(result.current.busy.get()).toBe(false);
  });

  it("tells when it is busy and when it settles, once each", () => {
    const { scheduler, result, rerender } = mountReady(playing());
    scheduler.advance(1000);
    const heard: boolean[] = [];
    result.current.busy.subscribe(() => heard.push(result.current.busy.get()));

    rerender({ state: idle, ready: true });
    scheduler.advance(6000);

    expect(heard).toEqual([true, false]);
    expect(result.current.frame.away).toBe(true);
  });

  it("the shelf can show once an eject has finished: busy only while its sequence plays", () => {
    const { scheduler, result, rerender } = mountReady(cued);
    expect(result.current.busy.get()).toBe(false);

    rerender({ state: idle, ready: true });
    expect(result.current.busy.get()).toBe(true);
    scheduler.advance(5000);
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

  it("the outgoing rings stay until the edge and the incoming ones show from the first tick after it", () => {
    const { scheduler, result, rerender } = mountSides(onSide(0, "needle_up"));
    expect(result.current.frame.outgoing).toBe(false);

    rerender({ state: onSide(1), ready: false });
    scheduler.advance(1000);
    expect(result.current.frame.outgoing).toBe(true);
    expect(result.current.frame.squash).toBeNull();

    rerender({ state: onSide(1), ready: true });
    const seen: { squash: Squash | null; outgoing: boolean }[] = [];
    scheduler.advance(3000, () => {
      const { squash, outgoing } = result.current.frame;
      seen.push({ squash, outgoing });
    });

    // Every tick before the edge, the edge included, and the arm going back before it, keeps the side that was up.
    const edge = seen.map(({ squash }) => squash?.width).lastIndexOf("edge");
    const after = seen.findIndex(({ squash }) => squash?.half === "after");
    expect(edge).toBeGreaterThan(-1);
    expect(after).toBe(edge + 1);
    for (const { squash, outgoing } of seen.slice(0, after)) expect([squash?.half, outgoing]).toEqual([squash?.half, true]);
    // From the first tick after the edge the new side's rings show, to the last tick of the flip and beyond.
    for (const { squash, outgoing } of seen.slice(after)) expect([squash?.half, outgoing]).toEqual([squash?.half, false]);
    expect(seen.at(-1)).toEqual({ squash: null, outgoing: false });
  });

  it("during a disc change the outgoing rings stay until the new record lands and the incoming rings are drawn from the first landing tick", () => {
    const { scheduler, result, rerender } = mountSides(onSide(0, "needle_up"));

    rerender({ state: onSide(2), ready: false });
    scheduler.advance(1000);
    expect(result.current.frame.outgoing).toBe(true);

    rerender({ state: onSide(2), ready: true });
    const seen: { away: boolean; outgoing: boolean }[] = [];
    scheduler.advance(6000, () => seen.push({ away: result.current.frame.away, outgoing: result.current.frame.outgoing }));
    const incoming = seen.findIndex(({ outgoing }) => !outgoing);

    expect(incoming).toBeGreaterThan(0);
    expect(seen.slice(0, incoming).every(({ outgoing }) => outgoing)).toBe(true);
    expect(seen.slice(incoming).every(({ outgoing }) => !outgoing)).toBe(true);
    // The record is out of the platter on the lift and through the flight, and is still out on the landing ticks,
    // where the new side takes over: the two landing ticks are two ticks of 83 ms on 16 ms frames.
    expect(seen[incoming]!.away).toBe(true);
    expect(seen.filter(({ away, outgoing }) => away && !outgoing).length).toBeGreaterThanOrEqual(2 * 4);
    expect(seen.at(-1)).toEqual({ away: false, outgoing: false });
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

describe("useMotion carries the squash of a same-disc flip (R2-D8)", () => {
  const onSide = (side: number, phase: "needle_up" | "cued" | "playing" = "cued"): TurntableViewState => ({
    kind: "record",
    snapshot:
      phase === "playing"
        ? snapshot({ phase, side, side_ms: 100_000 })
        : snapshot({ phase, side, track: null, track_ms: null, side_ms: null }),
    at: 0,
    sides: fourSides,
    notice: null,
  });
  const rest = armTuple("cued", null);

  function mountFlip(initial: TurntableViewState, reduced = false) {
    const scheduler = new FakeScheduler();
    const hook = renderHook(
      ({ state, ready, reducedMotion }) => useMotion(state, { reducedMotion, scheduler, ready }),
      { initialProps: { state: initial, ready: true, reducedMotion: reduced } },
    );
    return { scheduler, ...hook };
  }

  interface Seen {
    at: number;
    squash: Squash | null;
    arm: MotionFrame["arm"];
    outgoing: boolean;
    speed: number;
    phase: number;
    labelAngle: number;
    shadowLift: boolean;
  }

  /** Every frame of 16 ms for `ms`, each with its time since the start of the trace. */
  function trace(scheduler: FakeScheduler, result: { current: { frame: MotionFrame } }, ms: number): Seen[] {
    const start = scheduler.time;
    const seen: Seen[] = [];
    scheduler.advance(ms, () => {
      const { squash, arm, outgoing, speed, phase, labelAngle: angle, shadowLift } = result.current.frame;
      seen.push({ at: scheduler.time - start, squash, arm: { ...arm }, outgoing, speed, phase, labelAngle: angle, shadowLift });
    });
    return seen;
  }

  /** The runs of one look: where each squash step begins and how long it was seen for, the arm's steps left out. */
  function looks(seen: Seen[]) {
    const runs: { squash: Squash; from: number; to: number }[] = [];
    seen.forEach(({ squash, at }, index) => {
      if (squash === null) return;
      const open = runs.at(-1);
      if (open !== undefined && open.squash === squash && seen[index - 1]?.squash === squash) open.to = at;
      else runs.push({ squash, from: at, to: at });
    });
    return runs;
  }

  it("during a flip the frame carries the squash step of the sequence on every tick: widths 100, 70, 35, edge, 35, 70, 100 and the lift", () => {
    const { scheduler, result, rerender } = mountFlip(onSide(0, "needle_up"));
    expect(result.current.frame.squash).toBeNull();

    rerender({ state: onSide(1), ready: true, reducedMotion: false });
    const runs = looks(trace(scheduler, result, 3000));

    // Nine looks, one after the other: the lift opens 1 then 2, the squash and the edge at 2, the lowering 2 then 1.
    expect(runs.map(({ squash }) => [squash.width, squash.half, squash.lift])).toEqual([
      [100, "before", 1],
      [100, "before", 2],
      [70, "before", 2],
      [35, "before", 2],
      ["edge", "before", 2],
      [35, "after", 2],
      [70, "after", 2],
      [100, "after", 2],
      [100, "after", 1],
    ]);
    // Seven widths, in that order, each step once (a structural count) ...
    const widths = runs.map(({ squash }) => squash.width).filter((width, i, all) => width !== all[i - 1]);
    expect(widths).toEqual([100, 70, 35, "edge", 35, 70, 100]);
    // ... and each held for at least the measured ticks (a floor: a frame of 16 ms either side), the last included.
    const ticks = [LIFT_TICKS, LIFT_TICKS, ...Array(6).fill(SQUASH_HOLD_TICKS), DROP_TICKS];
    runs.forEach((run, i) => {
      const end = runs[i + 1]?.from ?? run.to + 16;
      expect(end - run.from, `look ${i}`).toBeGreaterThanOrEqual(ticks[i]! * FRAME_MS - 16);
    });
    // The step is a step of the sequence: the frame is never squashed after the flip.
    expect(result.current.frame.squash).toBeNull();
  });

  it("the arm of the frame is the rest tuple on every flip tick and the platter does not turn", () => {
    const { scheduler, result, rerender } = mountFlip(onSide(0, "needle_up"));
    const before = result.current.frame;
    const [phase, angle] = [before.phase, before.labelAngle];

    rerender({ state: onSide(1), ready: true, reducedMotion: false });
    const squashed = trace(scheduler, result, 3000).filter(({ squash }) => squash !== null);

    expect(squashed.length).toBeGreaterThan(15);
    for (const frame of squashed) {
      expect(frame.arm).toEqual(rest);
      expect([frame.speed, frame.phase, frame.labelAngle, frame.shadowLift]).toEqual([0, phase, angle, false]);
    }
  });

  it("the outgoing rings stay until the edge and the incoming ones show from the first tick after it (every look)", () => {
    const { scheduler, result, rerender } = mountFlip(onSide(0, "needle_up"));
    rerender({ state: onSide(1), ready: true, reducedMotion: false });

    for (const { squash, outgoing } of trace(scheduler, result, 3000).filter(({ squash: s }) => s !== null)) {
      expect([squash!.width, squash!.half, outgoing]).toEqual([squash!.width, squash!.half, squash!.half === "before"]);
    }
  });

  it("a flip waits for the record's data like a load: it starts only once ready", () => {
    const { scheduler, result, rerender } = mountFlip(onSide(0, "needle_up"));

    rerender({ state: onSide(1), ready: false, reducedMotion: false });
    for (const { squash } of trace(scheduler, result, 1500)) expect(squash).toBeNull();
    expect(result.current.frame.squash).toBeNull();
    expect(result.current.busy.get()).toBe(true);

    rerender({ state: onSide(1), ready: true, reducedMotion: false });
    const ran = trace(scheduler, result, 3000);
    expect(ran.some(({ squash }) => squash !== null)).toBe(true);
    expect(result.current.frame.squash).toBeNull();
  });

  it("a flip replaced by an eject or a disc change leaves no squash behind", () => {
    for (const [name, to] of [
      ["eject", idle],
      ["change disc", onSide(2)],
    ] as const) {
      // Part-way through the flip, at the edge: the arm is back and the record is on its edge.
      const mid = mountFlip(onSide(0, "needle_up"));
      mid.rerender({ state: onSide(1), ready: true, reducedMotion: false });
      for (let i = 0; i < 400 && mid.result.current.frame.squash?.width !== "edge"; i++) mid.scheduler.advance(16);
      expect(mid.result.current.frame.squash?.width, `${name} started from the edge`).toBe("edge");

      mid.rerender({ state: to, ready: true, reducedMotion: false });
      expect([name, mid.result.current.frame.squash]).toEqual([name, null]);
      for (const { squash } of trace(mid.scheduler, mid.result, 4000)) expect([name, squash]).toEqual([name, null]);
    }
  });

  it("reduced motion: the new side at once, no squash, no lift, outgoing false", () => {
    const { scheduler, result, rerender } = mountFlip(onSide(0, "needle_up"), true);

    rerender({ state: onSide(1), ready: true, reducedMotion: true });

    expect(scheduler.pending).toBe(0);
    expect(result.current.busy.get()).toBe(false);
    expect([result.current.frame.squash, result.current.frame.outgoing, result.current.frame.shadowLift]).toEqual([null, false, false]);
    expect(result.current.frame.arm).toEqual(rest);
    scheduler.advance(3000);
    expect(result.current.frame.squash).toBeNull();
  });

  it("a disc change and a load carry no squash", () => {
    const change = mountFlip(onSide(0, "needle_up"));
    change.rerender({ state: onSide(2), ready: true, reducedMotion: false });
    const changed = trace(change.scheduler, change.result, 4000);
    expect(changed.length).toBeGreaterThan(30);
    for (const { squash } of changed) expect(squash).toBeNull();

    const load = mountFlip(idle);
    load.rerender({ state: onSide(0), ready: true, reducedMotion: false });
    const loaded = trace(load.scheduler, load.result, 3000);
    expect(loaded.length).toBeGreaterThan(10);
    for (const { squash } of loaded) expect(squash).toBeNull();
  });
});

describe("useMotion carries the trip of a load, an eject and a disc change (R2-D2, R2-D3)", () => {
  /** The crate cover rect at 3x in the pixel face (5.69c). */
  const ORIGIN: Rect = { x: 45, y: 79, w: 110, h: 110 };
  const rest = armTuple("cued", null);
  /** The tick the hold waits on: the last of the hold's three. */
  const WAIT = DIM_TICKS + COVER_TICKS + HOLD_TICKS - 1;
  const onSide = (side: number, phase: "needle_up" | "cued" = "cued"): TurntableViewState => ({
    kind: "record",
    snapshot: snapshot({ phase, side, track: null, track_ms: null, side_ms: null }),
    at: 0,
    sides: fourSides,
    notice: null,
  });
  const same = (a: Rect | null | undefined, b: Rect) => a != null && a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h;

  function mountTrip(initial: TurntableViewState, reduced = false) {
    const scheduler = new FakeScheduler();
    const hook = renderHook(
      ({ state, ready, reducedMotion }) => useMotion(state, { reducedMotion, scheduler, ready, origin: ORIGIN }),
      { initialProps: { state: initial, ready: true, reducedMotion: reduced } },
    );
    return { scheduler, ...hook };
  }

  interface Seen {
    at: number;
    trip: Trip | null;
    arm: MotionFrame["arm"];
    away: boolean;
    outgoing: boolean;
    speed: number;
    phase: number;
    labelAngle: number;
    shadowLift: boolean;
  }

  /** Every frame of 16 ms for `ms`, each with its time since the start of the trace. */
  function trace(scheduler: FakeScheduler, result: { current: { frame: MotionFrame } }, ms: number): Seen[] {
    const start = scheduler.time;
    const seen: Seen[] = [];
    scheduler.advance(ms, () => {
      const { trip, arm, away, outgoing, speed, phase, labelAngle: angle, shadowLift } = result.current.frame;
      seen.push({ at: scheduler.time - start, trip, arm: { ...arm }, away, outgoing, speed, phase, labelAngle: angle, shadowLift });
    });
    return seen;
  }

  /** The distinct trip steps of a trace, one per tick (a tick is one object, shared by the frames that show it). */
  const ticks = (seen: Seen[]) => seen.map(({ trip }) => trip).filter((trip, index, all) => trip !== null && trip !== all[index - 1]);

  it("the load starts at once: the dither and the cover run before the record data is ready", () => {
    const { scheduler, result, rerender } = mountTrip(idle);
    rerender({ state: cued, ready: false, reducedMotion: false });

    expect(result.current.frame.trip).toMatchObject({ dim: 1 });
    expect(result.current.frame.trip!.cover).toMatchObject(ORIGIN);
    expect(result.current.busy.get()).toBe(true);
    const seen = trace(scheduler, result, 600);
    expect(seen.some(({ trip }) => trip?.dim === 3)).toBe(true);
    expect(seen.some(({ trip }) => trip?.cover != null && !same(trip.cover, ORIGIN) && !same(trip.cover, bayCover))).toBe(true);
  });

  it("at the hold the load waits for the data: not ready, it stays on the last hold tick for as long as it takes, and the ticks after it resume on the first tick the data is ready and never before", () => {
    const { scheduler, result, rerender } = mountTrip(idle);
    rerender({ state: cued, ready: false, reducedMotion: false });

    const waiting = trace(scheduler, result, 6000);
    // Nothing leaves the hold: the dither stays, the cover stays on the bay, and no disc is ever out.
    expect(result.current.frame.trip).toEqual(loadTrip(ORIGIN)[WAIT]);
    expect(waiting.every(({ trip }) => trip !== null && trip.disc === null)).toBe(true);
    expect(waiting.slice(-100).every(({ trip }) => trip === waiting.at(-1)!.trip)).toBe(true);
    expect(result.current.busy.get()).toBe(true);
    expect(scheduler.pending).toBeGreaterThan(0);

    rerender({ state: cued, ready: true, reducedMotion: false });
    const resumed = trace(scheduler, result, 4000);
    const out = resumed.find(({ trip }) => trip?.disc != null);
    expect(out).toBeDefined();
    expect(out!.trip!.disc).toMatchObject({ size: 82, above: false });
    expect(out!.at).toBeLessThanOrEqual(2 * 16);
    expect(resumed.at(-1)).toMatchObject({ trip: null, away: false });
    expect(result.current.busy.get()).toBe(false);
  });

  it("with the data already ready the hold lasts exactly its floor, 3 ticks, and the load goes on", () => {
    const { scheduler, result, rerender } = mountTrip(idle);
    rerender({ state: cued, ready: true, reducedMotion: false });

    const seen = trace(scheduler, result, 5000);
    const arrived = seen.find(({ trip }) => same(trip?.cover, bayCover))!;
    const out = seen.find(({ trip }) => trip?.disc != null)!;
    // The cover is on the bay for its arrival tick and the 3 ticks of the hold, with no disc yet: 4 ticks.
    expect(out.at - arrived.at).toBeGreaterThanOrEqual((HOLD_TICKS + 1) * FRAME_MS - 16);
    expect(out.at - arrived.at).toBeLessThanOrEqual((HOLD_TICKS + 1) * FRAME_MS + 16);
    expect(seen.at(-1)).toMatchObject({ trip: null, away: false });
  });

  it("during a trip the frame carries the trip step of the sequence on every tick: a load, an eject and a disc change", () => {
    const load = mountTrip(idle);
    load.rerender({ state: cued, ready: true, reducedMotion: false });
    const loaded = ticks(trace(load.scheduler, load.result, 5000));
    expect(loaded).toEqual(loadTrip(ORIGIN));
    // R3-4: one smooth line of 14 grow ticks makes a load 47 ticks (with the six dim levels of R3-3) and a disc change 48.
    expect(loaded).toHaveLength(47);
    expect(load.result.current.frame.trip).toBeNull();

    const eject = mountTrip(cued);
    eject.rerender({ state: idle, ready: true, reducedMotion: false });
    const ejected = ticks(trace(eject.scheduler, eject.result, 5000));
    expect(ejected).toEqual(ejectTrip(ORIGIN));
    expect(ejected).toHaveLength(47);
    expect(eject.result.current.frame).toMatchObject({ trip: null, away: true });

    const change = mountTrip(onSide(0, "needle_up"));
    change.rerender({ state: onSide(2), ready: true, reducedMotion: false });
    const changed = ticks(trace(change.scheduler, change.result, 6000));
    expect(changed).toEqual(changeDiscTrip());
    expect(changed).toHaveLength(48);
    expect(change.result.current.frame).toMatchObject({ trip: null, away: false, outgoing: false });
  });

  it("the arm of the frame is the rest tuple on every trip tick and the platter does not start turning", () => {
    for (const [initial, next] of [[idle, cued], [cued, idle]] as const) {
      const { scheduler, result, rerender } = mountTrip(initial);
      rerender({ state: next, ready: true, reducedMotion: false });
      const seen = trace(scheduler, result, 5000).filter(({ trip }) => trip != null);

      expect(seen.length).toBeGreaterThan(100);
      for (const frame of seen) {
        expect(frame.arm).toEqual(rest);
        expect([frame.speed, frame.phase, frame.labelAngle, frame.shadowLift]).toEqual([0, 0, 0, false]);
      }
    }
  });

  it("a trip replaced by an eject, a flip or a disc change leaves no dither, cover or disc behind", () => {
    // An eject before the landing: the old trip is gone at once.
    const eject = mountTrip(idle);
    eject.rerender({ state: cued, ready: true, reducedMotion: false });
    trace(eject.scheduler, eject.result, 1500);
    expect(eject.result.current.frame.trip).not.toBeNull();
    eject.rerender({ state: idle, ready: true, reducedMotion: false });
    expect(eject.result.current.frame.trip).toBeNull();
    expect(trace(eject.scheduler, eject.result, 3000).every(({ trip }) => trip === null)).toBe(true);

    // A flip: the squash steps and the arm have no trip, so none is left on any frame (the flip waits for its data first).
    const flip = mountTrip(idle);
    flip.rerender({ state: onSide(0), ready: true, reducedMotion: false });
    trace(flip.scheduler, flip.result, 1500);
    expect(flip.result.current.frame.trip).not.toBeNull();
    flip.rerender({ state: onSide(1), ready: false, reducedMotion: false });
    expect(flip.result.current.frame.trip).toBeNull();
    flip.rerender({ state: onSide(1), ready: true, reducedMotion: false });
    let [leftover, squashed] = [0, 0];
    flip.scheduler.advance(4000, () => {
      if (flip.result.current.frame.trip !== null) leftover += 1;
      if (flip.result.current.frame.squash !== null) squashed += 1;
    });
    expect([leftover, squashed > 0]).toEqual([0, true]);

    // A disc change: nothing of the load's dither or cover is left, only the disc change's own ticks (no dim).
    const change = mountTrip(idle);
    change.rerender({ state: onSide(0), ready: true, reducedMotion: false });
    trace(change.scheduler, change.result, 1500);
    change.rerender({ state: onSide(2), ready: true, reducedMotion: false });
    const changed = trace(change.scheduler, change.result, 6000);
    expect(changed.some(({ trip }) => trip !== null)).toBe(true);
    for (const { trip } of changed) if (trip !== null) expect([trip.dim, trip.cover]).toMatchObject([0, bayCover]);
  });

  it("(R3-3) the wait holds trip tick 17 and a long wait leaves everything still with the cover on the bay and the shelf gone", () => {
    const { scheduler, result, rerender } = mountTrip(idle);
    rerender({ state: cued, ready: false, reducedMotion: false });
    const waiting = trace(scheduler, result, 8000);
    expect(WAIT).toBe(16);
    expect(result.current.frame.trip).toEqual(loadTrip(ORIGIN)[WAIT]);
    const held = waiting.slice(-200);
    expect(held.every(({ trip }) => trip === waiting.at(-1)!.trip)).toBe(true);
    expect(result.current.frame.trip).toMatchObject({ dim: 8, shelf: 0, disc: null });
    expect(result.current.frame.trip?.cover).toEqual(bayCover);
    expect(result.current.frame.shelf).toBe(0);
  });

  it("(R3-3) outside a trip the shelf is 16 with no record and 0 with one, and a load's frame follows the trip's own level", () => {
    const { scheduler, result, rerender } = mountTrip(idle);
    expect(result.current.frame.shelf).toBe(16);
    rerender({ state: cued, ready: true, reducedMotion: false });
    // The first trip tick is level 13 of 16, then the panel is gone while the cover and the disc travel.
    expect(result.current.frame.shelf).toBe(13);
    const levels = new Set<number>();
    scheduler.advance(6000, () => levels.add(result.current.frame.shelf));
    expect([...levels].sort((a, b) => a - b)).toEqual([0, 3, 5, 8, 11, 13]);
    expect(result.current.frame.trip).toBeNull();
    expect(result.current.frame.shelf).toBe(0);
    rerender({ state: playing(), ready: true, reducedMotion: false });
    scheduler.advance(6000);
    expect(result.current.frame.shelf).toBe(0);
  });

  it("(R3-3) the tick on which `trip` becomes null already has `shelf` 16: the panel is whole on the very tick the overlay lets go", () => {
    const { scheduler, result, rerender } = mountTrip(cued);
    rerender({ state: idle, ready: true, reducedMotion: false });
    const seen: { trip: MotionFrame["trip"]; shelf: number }[] = [];
    scheduler.advance(6000, () => seen.push({ trip: result.current.frame.trip, shelf: result.current.frame.shelf }));
    const last = seen.findIndex(({ trip }, k) => trip === null && seen[k - 1]?.trip != null);
    expect(last).toBeGreaterThan(0);
    // The trip's last tick leaves the panel at 13 of 16, and the next frame, with no trip, has it whole.
    expect(seen[last - 1]!.shelf).toBe(13);
    expect(seen[last]!.shelf).toBe(16);
    expect(seen.slice(last).every(({ shelf }) => shelf === 16)).toBe(true);
    // Through the trip the panel only comes back: the shelf never goes down.
    const during = seen.slice(0, last).map(({ shelf }) => shelf);
    expect(during).toEqual([...during].sort((a, b) => a - b));
    expect(during[0]).toBe(0);
  });

  it("(R3-3) a load that replaces another record has the shelf at 0 on every frame: no shelf was showing", () => {
    const { scheduler, result, rerender } = mountTrip(idle);
    rerender({ state: cued, ready: true, reducedMotion: false });
    scheduler.advance(6000);
    rerender({ state: { ...cued, snapshot: { ...(cued as { snapshot: object }).snapshot, album_id: "z9" } } as TurntableViewState, ready: true, reducedMotion: false });
    expect(result.current.frame.trip).toMatchObject({ dim: 1, shelf: 13 });
    const seen = new Set<number>([result.current.frame.shelf]);
    scheduler.advance(6000, () => seen.add(result.current.frame.shelf));
    expect([...seen]).toEqual([0]);
  });

  it("(R3-3) under reduced motion there is no trip and the shelf goes between 16 and 0 at once", () => {
    const { result, rerender } = mountTrip(idle, true);
    expect(result.current.frame.shelf).toBe(16);
    rerender({ state: cued, ready: true, reducedMotion: true });
    expect([result.current.frame.trip, result.current.frame.shelf]).toEqual([null, 0]);
    rerender({ state: idle, ready: true, reducedMotion: true });
    expect([result.current.frame.trip, result.current.frame.shelf]).toEqual([null, 16]);
  });

  it("an eject that arrives before the record has landed has nothing to show: the shelf is back at once", () => {
    const { scheduler, result, rerender } = mountTrip(idle);
    rerender({ state: cued, ready: true, reducedMotion: false });
    trace(scheduler, result, 1200);
    expect(result.current.busy.get()).toBe(true);

    rerender({ state: idle, ready: true, reducedMotion: false });

    expect(result.current.busy.get()).toBe(false);
    expect(result.current.frame).toMatchObject({ trip: null, away: true, outgoing: false, shelf: 16 });
    scheduler.advance(3000);
    expect(scheduler.pending).toBe(0);
  });

  it("an eject that arrives while the load still waits for its data has nothing to show either", () => {
    const { scheduler, result, rerender } = mountTrip(idle);
    rerender({ state: cued, ready: false, reducedMotion: false });
    trace(scheduler, result, 3000);
    expect(result.current.frame.trip).toEqual(loadTrip(ORIGIN)[WAIT]);

    rerender({ state: idle, ready: false, reducedMotion: false });

    expect(result.current.busy.get()).toBe(false);
    expect(result.current.frame).toMatchObject({ trip: null, away: true });
  });

  it("an eject that arrives once the record has landed runs the whole eject", () => {
    const { scheduler, result, rerender } = mountTrip(idle);
    rerender({ state: cued, ready: true, reducedMotion: false });
    // 41.4 ticks in: the first dim-out tick (trip tick 42), the record is on the platter.
    trace(scheduler, result, 3450);
    expect(result.current.frame.trip).toMatchObject({ away: false, dim: 7, disc: { size: 125, shadow: 0 } });
    expect(result.current.frame.trip?.cover).toEqual(bayCover);

    rerender({ state: idle, ready: true, reducedMotion: false });
    expect(result.current.busy.get()).toBe(true);
    const seen = trace(scheduler, result, 5000);

    expect(ticks(seen)).toEqual(ejectTrip(ORIGIN));
    expect(result.current.frame).toMatchObject({ trip: null, away: true });
    expect(result.current.busy.get()).toBe(false);
  });

  it("a load into a playing record goes to the groove of the progress when the data arrives, not to the one it had before the sides were known", () => {
    const unknown: TurntableViewState = { kind: "record", snapshot: snapshot({ phase: "playing", side_ms: 450_000 }), at: 0, sides: null, notice: null };
    const { scheduler, result, rerender } = mountTrip(idle);
    rerender({ state: unknown, ready: false, reducedMotion: false });
    trace(scheduler, result, 3000);
    expect(result.current.frame.trip).toEqual(loadTrip(ORIGIN)[WAIT]);

    // The sides are there: the progress of the side is known and the arm goes to its groove.
    rerender({ state: playing(), ready: true, reducedMotion: false });
    const seen = trace(scheduler, result, 6000);

    // The needle comes down on the groove of the progress, and stays there: it never settles on one and moves to another.
    const down = seen.findIndex(({ arm }) => arm.lever === "down");
    expect(down).toBeGreaterThan(-1);
    expect(seen.slice(down).every(({ arm }) => arm.pose === 16 && arm.lever === "down")).toBe(true);
    expect(seen.at(-1)).toMatchObject({ trip: null, away: false });
    expect(result.current.frame.arm).toEqual(armTuple("playing", 0.5));
  });

  it("reduced motion: the final frame at once, no trip, no wait, outgoing false", () => {
    const { scheduler, result, rerender } = mountTrip(idle, true);
    rerender({ state: cued, ready: false, reducedMotion: true });
    expect(result.current.frame).toMatchObject({ trip: null, away: false, outgoing: false });
    expect(result.current.busy.get()).toBe(false);
    expect(scheduler.pending).toBe(0);

    rerender({ state: idle, ready: false, reducedMotion: true });
    expect(result.current.frame).toMatchObject({ trip: null, away: true, outgoing: false });
    expect(result.current.busy.get()).toBe(false);

    const change = mountTrip(onSide(0, "needle_up"), true);
    change.rerender({ state: onSide(2), ready: false, reducedMotion: true });
    expect(change.result.current.frame).toMatchObject({ trip: null, away: false, outgoing: false });
    expect(change.scheduler.pending).toBe(0);
  });

  it("turning reduced motion on during a trip ends it at once on the resting frame: a load, an eject and a disc change, with nothing left to play", () => {
    const cases = [
      ["load", mountTrip(idle), cued, { trip: null, away: false, outgoing: false }],
      ["eject", mountTrip(cued), idle, { trip: null, away: true, outgoing: false }],
      ["disc change", mountTrip(onSide(0, "needle_up")), onSide(2), { trip: null, away: false, outgoing: false }],
    ] as const;
    for (const [name, mounted, next, final] of cases) {
      const { scheduler, result, rerender } = mounted;
      rerender({ state: next, ready: true, reducedMotion: false });
      scheduler.advance(1200);
      expect(result.current.frame.trip, `${name} is under way`).not.toBeNull();
      expect(result.current.busy.get(), name).toBe(true);

      rerender({ state: next, ready: true, reducedMotion: true });

      expect([name, result.current.frame]).toEqual([name, expect.objectContaining(final)]);
      expect(result.current.frame.squash, name).toBeNull();
      expect(result.current.busy.get(), name).toBe(false);
      expect(scheduler.pending, name).toBe(0);
      scheduler.advance(5000);
      expect(result.current.frame, name).toMatchObject(final);
    }
  });

  // Pin, green from the start: a flip and a disc change are held for their data as before.
  it("a flip and a disc change still wait for their data and for the sleeve to be back", () => {
    for (const side of [1, 2]) {
      const { scheduler, result, rerender } = mountTrip(onSide(0, "needle_up"));
      const from = result.current.frame.arm;

      rerender({ state: onSide(side), ready: false, reducedMotion: false });
      scheduler.advance(1500);

      expect(result.current.frame.trip ?? null).toBeNull();
      expect(result.current.frame).toMatchObject({ squash: null, outgoing: true });
      expect(result.current.frame.arm).toEqual(from);
      expect(result.current.busy.get()).toBe(true);
      expect(scheduler.pending).toBe(0);
    }
  });
});

describe("useMotion says when a trip runs (R3-8)", () => {
  const ORIGIN: Rect = { x: 45, y: 79, w: 110, h: 110 };
  const onSide = (side: number, phase: "needle_up" | "cued" = "cued"): TurntableViewState => ({
    kind: "record",
    snapshot: snapshot({ phase, side, track: null, track_ms: null, side_ms: null }),
    at: 0,
    sides: fourSides,
    notice: null,
  });
  function mountTrip(initial: TurntableViewState) {
    const scheduler = new FakeScheduler();
    const hook = renderHook(
      ({ state, ready }) => useMotion(state, { scheduler, ready, origin: ORIGIN }),
      { initialProps: { state: initial, ready: true } },
    );
    return { scheduler, ...hook };
  }
  /** Whether a trip runs on every frame until the loop stops, and the number of frames. */
  function runOut(scheduler: FakeScheduler, motion: { tripping: { get: () => boolean } }) {
    const seen: boolean[] = [];
    scheduler.advance(8000, () => seen.push(motion.tripping.get()));
    return seen;
  }

  it("is true through the whole of a load, an eject and a disc change, and false once each is over", () => {
    const load = mountTrip(idle);
    expect(load.result.current.tripping.get()).toBe(false);
    load.rerender({ state: cued, ready: true });
    expect(load.result.current.tripping.get()).toBe(true);
    const seen = runOut(load.scheduler, load.result.current);
    expect(seen.length).toBeGreaterThan(40);
    expect(seen.slice(0, -1).every(Boolean)).toBe(true);
    expect(load.result.current.tripping.get()).toBe(false);

    load.rerender({ state: idle, ready: true });
    expect(load.result.current.tripping.get()).toBe(true);
    const out = runOut(load.scheduler, load.result.current);
    expect(out.slice(0, -1).every(Boolean)).toBe(true);
    expect(load.result.current.tripping.get()).toBe(false);

    const change = mountTrip(onSide(0));
    change.scheduler.advance(8000);
    change.rerender({ state: onSide(2), ready: true });
    expect(change.result.current.tripping.get()).toBe(true);
    const across = runOut(change.scheduler, change.result.current);
    expect(across.slice(0, -1).every(Boolean)).toBe(true);
    expect(change.result.current.tripping.get()).toBe(false);
  });

  it("is true while a disc change is held for its data or the sleeve, and false while a flip is", () => {
    const change = mountTrip(onSide(0, "needle_up"));
    change.rerender({ state: onSide(2), ready: false });
    expect(change.result.current.busy.get()).toBe(true);
    expect(change.result.current.tripping.get()).toBe(true);

    const flip = mountTrip(onSide(0, "needle_up"));
    flip.rerender({ state: onSide(1), ready: false });
    expect(flip.result.current.busy.get()).toBe(true);
    expect(flip.result.current.tripping.get()).toBe(false);
  });

  it("is false for a drop, a lift and a flip, which are busy but not trips: it is not derived from busy", () => {
    const drop = mountTrip(onSide(0, "cued"));
    const dropped: TurntableViewState = { kind: "record", snapshot: snapshot({ phase: "playing", side: 0, side_ms: 1_000 }), at: 0, sides: fourSides, notice: null };
    drop.rerender({ state: dropped, ready: true });
    expect(drop.result.current.busy.get()).toBe(true);
    const during = runOut(drop.scheduler, { tripping: drop.result.current.tripping }).length;
    expect(during).toBeGreaterThan(0);

    const flip = mountTrip(onSide(0, "needle_up"));
    flip.rerender({ state: onSide(1, "cued"), ready: true });
    expect(flip.result.current.busy.get()).toBe(true);
    expect(flip.result.current.tripping.get()).toBe(false);
  });

  it("tells its listeners when it changes", () => {
    const { scheduler, result, rerender } = mountTrip(idle);
    let heard = 0;
    result.current.tripping.subscribe(() => (heard += 1));

    rerender({ state: cued, ready: true });
    expect(heard).toBe(1);
    scheduler.advance(8000);
    expect(heard).toBe(2);
  });

  it("is false under reduced motion: no trip", () => {
    const scheduler = new FakeScheduler();
    const { result, rerender } = renderHook(
      ({ state }) => useMotion(state, { reducedMotion: true, scheduler, origin: ORIGIN }),
      { initialProps: { state: idle as TurntableViewState } },
    );
    rerender({ state: cued });
    expect(result.current.tripping.get()).toBe(false);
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

  it("a lift that a sequence has cut short is not rejoined part-way: the next one starts whole, on its own step, and lasts at least the measured steps", () => {
    const mounted = mountFloat(playing());
    const count = playUntilLifted(mounted);
    const { scheduler, result, rerender } = mounted;

    // The needle goes up and comes down again inside the turn of the lift: two short sequences, then playing once more.
    scheduler.advance(80);
    rerender({ state: needleUp, ready: true, reduced: false });
    scheduler.advance(400);
    rerender({ state: playing(450_000, scheduler.time), ready: true, reduced: false });
    const runs: { start: number; steps: Set<number>; ended: boolean }[] = [];
    let open: (typeof runs)[number] | null = null;
    let backAt: number | null = null;
    scheduler.advance(10_000, () => {
      const step = count();
      if (result.current.busy.get()) return;
      backAt ??= step;
      if (result.current.frame.shadowLift) {
        if (open === null) runs.push((open = { start: step, steps: new Set(), ended: false }));
        open.steps.add(step);
      } else if (open !== null) {
        open.ended = true;
        open = null;
      }
    });

    // The sequences ended inside the window, so there was a window left to tempt the float.
    expect(backAt! % SHADOW_CYCLE_STEPS).toBeGreaterThan(DISC_STEPS_PER_TURN);
    expect(backAt! % SHADOW_CYCLE_STEPS).toBeLessThan(SHADOW_CYCLE_STEPS - 2);
    expect(runs.length).toBeGreaterThanOrEqual(1);
    // The first lift back starts on the first step of its own window, never part-way into the one that was cut.
    expect(runs[0]!.start).toBeGreaterThan(backAt!);
    for (const run of runs) expect(run.start % SHADOW_CYCLE_STEPS).toBe(LIFT_STEPS[0]);
    for (const run of runs.filter((candidate) => candidate.ended)) expect(run.steps.size).toBeGreaterThanOrEqual(LIFT_STEPS.length);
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

describe("useMotion shows the needle-up look (R2-D12)", () => {
  /** Frames of 16 ms from a change, each read with its time since the change. */
  function trace(scheduler: FakeScheduler, result: { current: { frame: MotionFrame } }, ms: number) {
    const start = scheduler.time;
    const seen: { at: number; frame: MotionFrame; arm: MotionFrame["arm"] }[] = [];
    scheduler.advance(ms, () => {
      const frame = result.current.frame;
      seen.push({ at: scheduler.time - start, frame: { ...frame }, arm: { ...frame.arm } });
    });
    return seen;
  }

  it("Lift: the lever and the light first, the lifted look a tick later, during the spin-down and before the platter has stopped", () => {
    const { scheduler, result, rerender } = mount(playing());
    scheduler.advance(1000);
    expect(result.current.frame.speed).toBe(1);

    rerender({ state: needleUp, reduced: false });
    expect(result.current.frame.arm).toMatchObject({ lever: "up", light: "on", lifted: false });
    const seen = trace(scheduler, result, 2000);

    const rise = seen.find(({ arm }) => arm.lifted)!;
    expect(rise.at).toBeGreaterThanOrEqual(NEEDLE_LOOK_TICKS * FRAME_MS - 16);
    expect(rise.at).toBeLessThan(SPIN_DOWN_S * 1000);
    expect(rise.frame.speed).toBeGreaterThan(0);
    // It stays up to the end, on the same groove pose as when playing at that position.
    expect(seen.filter(({ at }) => at >= rise.at).every(({ arm }) => arm.lifted)).toBe(true);
    expect(seen.every(({ arm }) => arm.pose === 16)).toBe(true);
    expect(result.current.frame.arm).toEqual(armTuple("needle_up", 0.5));
    expect(result.current.frame.speed).toBe(0);
  });

  it("each step of the rise is held for at least a tick: the look changes once, on a tick boundary", () => {
    const { scheduler, result, rerender } = mount(playing());
    scheduler.advance(1000);
    rerender({ state: needleUp, reduced: false });
    const seen = [{ at: 0, arm: { ...result.current.frame.arm } }, ...trace(scheduler, result, 1000)];

    const changes = seen.filter(({ arm }, i) => i > 0 && (arm.lifted !== seen[i - 1]!.arm.lifted || arm.lever !== seen[i - 1]!.arm.lever));
    expect(changes.map(({ arm }) => arm.lifted)).toEqual([true]);
    // Two ticks hold at least a tick each: the rise lands at 83 ms, a frame of 16 ms either side.
    expect(changes[0]!.at).toBeGreaterThanOrEqual(FRAME_MS - 16);
    expect(changes[0]!.at).toBeLessThanOrEqual(2 * FRAME_MS);
  });

  it("Drop: the arm settles on the tick after, no later than the lever, and the pose does not change on any frame", () => {
    const { scheduler, result, rerender } = mount(needleUp);
    expect(result.current.frame.arm).toEqual(armTuple("needle_up", 0.5));

    rerender({ state: playing(450_000, scheduler.time), reduced: false });
    const seen = [{ at: 0, arm: { ...result.current.frame.arm } }, ...trace(scheduler, result, 2000)];

    expect(seen[0]!.arm.lifted).toBe(true);
    const settle = seen.find(({ arm }) => !arm.lifted)!;
    expect(settle.at).toBeGreaterThanOrEqual(NEEDLE_LOOK_TICKS * FRAME_MS - 16);
    const lever = seen.find(({ arm }) => arm.lever === "down")!;
    expect(settle.at).toBeLessThanOrEqual(lever.at);
    expect(seen.every(({ arm }) => arm.pose === 16 || arm.pose === groovePose((450_000 + scheduler.time) / 900_000))).toBe(true);
    expect(seen.filter(({ at }) => at >= settle.at).every(({ arm }) => !arm.lifted)).toBe(true);
  });

  it("the float and the lift never stack: playing to needle up and back never shows a float frame during the look", () => {
    const { scheduler, result, rerender } = mount(playing());
    // On a turn where the shadow floats, so the float is the thing that could stack.
    for (let i = 0; i < 600 && !result.current.frame.shadowLift; i++) scheduler.advance(16);
    expect(result.current.frame.shadowLift).toBe(true);

    const check = ({ arm, shadowLift }: MotionFrame) => {
      if (arm.lifted) {
        expect(shadowLift).toBe(false);
        expect(shadowFrame(arm, shadowLift)).toBe(UP_FIRST + arm.pose);
      }
    };
    rerender({ state: needleUp, reduced: false });
    check(result.current.frame);
    scheduler.advance(3000, () => check(result.current.frame));
    expect(result.current.frame.arm.lifted).toBe(true);
    expect(result.current.frame.shadowLift).toBe(false);

    rerender({ state: playing(450_000, scheduler.time), reduced: false });
    check(result.current.frame);
    scheduler.advance(8000, () => check(result.current.frame));
  });

  it("no lifted look in runout, cued or idle, and none on the way to them from playing", () => {
    for (const state of [record({ phase: "runout", side_ms: 900_000 }), cued, idle]) {
      const { scheduler, result, rerender } = mount(playing());
      scheduler.advance(1000);
      rerender({ state, reduced: false });
      expect(result.current.frame.arm.lifted).toBe(false);
      scheduler.advance(4000, () => expect(result.current.frame.arm.lifted).toBe(false));
      expect(result.current.frame.arm.lifted).toBe(false);
    }
  });

  it("a lifted arm asked to swing to rest settles to its seated frame before the first swing pose, then swings seated", () => {
    const { scheduler, result, rerender } = mount(needleUp);
    expect(result.current.frame.arm.lifted).toBe(true);

    rerender({ state: cued, reduced: false });
    const arms = [{ ...result.current.frame.arm }, ...trace(scheduler, result, 3000).map(({ arm }) => arm)];

    const firstSwing = arms.findIndex((arm) => arm.pose !== 16);
    expect(firstSwing).toBeGreaterThan(0);
    // Seated, on the same pose, before the swing starts, and never lifted again.
    const settled = arms.findIndex((arm) => !arm.lifted);
    expect(settled).toBeGreaterThanOrEqual(0);
    expect(settled).toBeLessThan(firstSwing);
    expect(arms[settled]!.pose).toBe(16);
    expect(arms.slice(settled).every((arm) => !arm.lifted)).toBe(true);
    expect(result.current.frame.arm).toEqual(armTuple("cued", null));
  });

  it("under reduced motion the lifted look is the final frame at once on Lift and the seated look at once on Drop, with no transition", () => {
    const { scheduler, result, rerender } = mount(playing(), true);
    expect(result.current.frame.arm.lifted).toBe(false);

    rerender({ state: needleUp, reduced: true });
    expect(result.current.frame.arm).toEqual({ pose: 16, lifted: true, lever: "up", light: "on" });
    expect(result.current.busy.get()).toBe(false);

    rerender({ state: playing(), reduced: true });
    expect(result.current.frame.arm).toEqual({ pose: 16, lifted: false, lever: "down", light: "off" });
    expect(result.current.busy.get()).toBe(false);
    expect(scheduler.pending).toBe(0);
  });
});
