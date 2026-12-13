import { renderHook } from "@testing-library/react";
import { fourSides, snapshot, sides } from "../testFixtures";
import type { TurntableSnapshot, TurntableViewState } from "../turntableState";
import { REST_POSE, RUNOUT_POSE, armTuple, labelAngle } from "./frames";
import { useMotion, type Scheduler } from "./useMotion";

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
