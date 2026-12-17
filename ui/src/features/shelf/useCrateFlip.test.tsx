import { act, renderHook } from "@testing-library/react";

import { FRAME_MS } from "../turntable/motion/transitions";
import type { Scheduler } from "../turntable/motion/useMotion";
import { FLIP_FRAMES } from "./crateFlip";
import { useCrateFlip, type CrateFlipRequest, type CrateFlipRun } from "./useCrateFlip";

/** A clock and a frame loop the test turns by hand, a whole tick at a time (as `useSleevePull.test`). */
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

  frame(ms = FRAME_MS) {
    this.time += ms;
    const [id, callback] = [...this.callbacks][0] ?? [];
    if (id === undefined || callback === undefined) return;
    this.callbacks.delete(id);
    callback(this.time);
  }
}

const PICTURE = 108;
const next: CrateFlipRequest = { from: 3, to: 4, seq: 1 };
const previous: CrateFlipRequest = { from: 4, to: 3, seq: 2 };

function mount(request: CrateFlipRequest | null = null, reducedMotion = false) {
  const scheduler = new FakeScheduler();
  const seen: (CrateFlipRun | null)[] = [];
  const hook = renderHook(
    ({ asked, reduced }) => {
      const run = useCrateFlip(asked, PICTURE, { reducedMotion: reduced, scheduler });
      // A render that React runs again for a change of state shows the same step twice: one entry per step.
      if ((seen.at(-1)?.step ?? null) !== (run?.step ?? null) || (seen.length === 0)) seen.push(run);
      return run;
    },
    { initialProps: { asked: request, reduced: reducedMotion } },
  );
  /** Runs the loop to its end, one tick at a time, and returns the number of ticks it took. */
  const run = () => {
    let ticks = 0;
    while (scheduler.pending > 0 && ticks < 40) {
      act(() => scheduler.frame());
      ticks += 1;
    }
    return ticks;
  };
  const ask = (asked: CrateFlipRequest | null) => hook.rerender({ asked, reduced: reducedMotion });
  return { scheduler, seen, run, ask, ...hook };
}

describe("useCrateFlip", () => {
  it("rests with no loop, and a request that is already there at mount starts nothing", () => {
    const rest = mount();
    expect(rest.result.current).toBeNull();
    expect(rest.scheduler.pending).toBe(0);

    const already = mount(next);
    expect(already.result.current).toBeNull();
    expect(already.scheduler.pending).toBe(0);
  });

  it("a request starts the first frame in the same render, so nothing is drawn at rest in between", () => {
    const { result, seen, ask } = mount();

    ask(next);

    expect(result.current?.step).toBe(0);
    expect(seen.map((run) => run?.step ?? null)).toEqual([null, 0]);
  });

  it("plays the 6 frames of the prototype one tick each, then rests: a flip is 6 ticks, 0.5 s, and no step is shorter", () => {
    const { result, seen, scheduler, ask, run } = mount();
    ask(next);
    const start = scheduler.now();

    const ticks = run();

    expect(seen.map((frame) => frame?.step ?? null)).toEqual([null, 0, 1, 2, 3, 4, 5, null]);
    expect(FLIP_FRAMES).toBe(6);
    // the loop runs the 5 steps after the first and the tick that rests: a floor of 6 ticks of the 12 fps clock
    expect(ticks).toBeGreaterThanOrEqual(FLIP_FRAMES);
    expect(scheduler.now() - start).toBeGreaterThanOrEqual(FLIP_FRAMES * FRAME_MS - 1);
    expect(result.current).toBeNull();
    expect(scheduler.pending).toBe(0);
  });

  it("carries the frame of crateFlip: next moves the leaving sleeve, previous the arriving one", () => {
    const forward = mount();
    forward.ask(next);
    expect(forward.result.current).toMatchObject({ step: 0, from: 3, to: 4, frame: { moving: "leaving", drop: 10 } });

    const backward = mount();
    backward.ask(previous);
    expect(backward.result.current).toMatchObject({ step: 0, from: 4, to: 3, frame: { moving: "arriving", drop: 108 } });
  });

  it("holds each step for a whole tick: a tick short of the next step shows the same one", () => {
    const { result, scheduler, ask } = mount();
    ask(next);

    act(() => scheduler.frame(FRAME_MS - 5));
    expect(result.current?.step).toBe(0);
    act(() => scheduler.frame(5));
    expect(result.current?.step).toBe(1);
  });

  it("a request in the middle of a flip cuts it at once: the crate rests, and no second flip plays", () => {
    const { result, scheduler, ask, run } = mount();
    ask(next);
    act(() => scheduler.frame());
    act(() => scheduler.frame());
    expect(result.current?.step).toBe(2);

    ask({ from: 4, to: 5, seq: 3 });

    expect(result.current).toBeNull();
    run();
    expect(result.current).toBeNull();
    expect(scheduler.pending).toBe(0);
  });

  it("the press after the cut starts a flip again, once the crate rests", () => {
    const { result, ask, run } = mount();
    ask(next);
    ask({ from: 4, to: 5, seq: 3 });
    run();

    ask({ from: 5, to: 6, seq: 4 });

    expect(result.current?.step).toBe(0);
  });

  it("no request (the album was changed from outside) stops a flip at once", () => {
    const { result, ask, scheduler } = mount();
    ask(next);
    expect(result.current).not.toBeNull();

    ask(null);

    expect(result.current).toBeNull();
    expect(scheduler.pending).toBe(0);
  });

  it("the same request again, after the flip, plays nothing", () => {
    const { result, ask, run } = mount();
    ask(next);
    run();

    ask({ ...next });

    expect(result.current).toBeNull();
  });

  it("reduced motion shows no frame at all: the final one at once", () => {
    const { result, seen, scheduler, ask } = mount(null, true);

    ask(next);

    expect(result.current).toBeNull();
    expect(seen.every((run) => run === null)).toBe(true);
    expect(scheduler.pending).toBe(0);
  });

  it("a request that comes while the crate is not showing it (reduced motion, then not) is not played late", () => {
    const { result, ask } = mount(null, true);
    ask(next);

    ask(next);

    expect(result.current).toBeNull();
  });

  it("stops its loop when it goes", () => {
    const { scheduler, ask, unmount } = mount();
    ask(next);
    expect(scheduler.pending).toBe(1);

    unmount();

    expect(scheduler.pending).toBe(0);
  });
});
