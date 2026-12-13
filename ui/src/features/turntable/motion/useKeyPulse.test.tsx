import { act, renderHook } from "@testing-library/react";

import { reduceMotion, restoreMotion } from "../testFixtures";
import { FRAME_MS } from "./transitions";
import { useKeyPulse } from "./useKeyPulse";
import type { Scheduler } from "./useMotion";

afterEach(restoreMotion);

/** A clock and a frame loop the test turns by hand. */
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

  /** Moves the clock on and runs the loop once. */
  frame(ms = FRAME_MS) {
    this.time += ms;
    const [id, callback] = [...this.callbacks][0] ?? [];
    if (id === undefined || callback === undefined) return;
    this.callbacks.delete(id);
    callback(this.time);
  }
}

function mount(options: { reducedMotion?: boolean } = {}) {
  const scheduler = new FakeScheduler();
  const hook = renderHook(() => useKeyPulse({ scheduler, ...options }));
  const pulsing = () => hook.result.current[0];
  const pulse = () => act(() => hook.result.current[1]());
  return { scheduler, pulsing, pulse, ...hook };
}

describe("useKeyPulse", () => {
  it("rests with no pulse and no loop", () => {
    const { pulsing, scheduler } = mount();

    expect(pulsing()).toBe(false);
    expect(scheduler.pending).toBe(0);
  });

  it("a pulse lasts 2 frames (2 x FRAME_MS) and then ends", () => {
    const { pulsing, pulse, scheduler } = mount();

    pulse();
    expect(pulsing()).toBe(true);
    act(() => scheduler.frame(FRAME_MS / 2));
    expect(pulsing()).toBe(true);
    act(() => scheduler.frame(FRAME_MS));
    expect(pulsing()).toBe(true);
    act(() => scheduler.frame(FRAME_MS / 2));

    expect(pulsing()).toBe(false);
    expect(scheduler.pending).toBe(0);
  });

  it("a press during a pulse restarts nothing: the running pulse ends on time", () => {
    const { pulsing, pulse, scheduler } = mount();
    pulse();
    act(() => scheduler.frame());
    expect(pulsing()).toBe(true);

    pulse();
    act(() => scheduler.frame());

    expect(pulsing()).toBe(false);
    expect(scheduler.pending).toBe(0);
  });

  it("a pulse asked less than 1/3 s after the last one started is skipped, and one asked at 1/3 s runs", () => {
    const { pulsing, pulse, scheduler } = mount();
    pulse();
    act(() => scheduler.frame(FRAME_MS * 2));
    expect(pulsing()).toBe(false);

    scheduler.time = 1000 / 3 - 1;
    pulse();
    expect(pulsing()).toBe(false);
    expect(scheduler.pending).toBe(0);

    scheduler.time = 1000 / 3;
    pulse();
    expect(pulsing()).toBe(true);
  });

  it("never more than three pulses in a second, however fast it is asked", () => {
    const { result, scheduler } = mount();
    let started = 0;
    let was = false;
    for (let at = 0; at < 1000; at += 10) {
      scheduler.time = at;
      act(() => result.current[1]());
      act(() => scheduler.frame(0));
      if (result.current[0] && !was) started += 1;
      was = result.current[0];
    }

    expect(started).toBe(3);
  });

  it.each([
    ["options.reducedMotion", () => undefined, true],
    ["the system", reduceMotion, undefined],
  ])("under reduced motion from %s no pulse starts", (_, setUp, reducedMotion) => {
    setUp();
    const { pulsing, pulse, scheduler } = mount({ reducedMotion });

    pulse();

    expect(pulsing()).toBe(false);
    expect(scheduler.pending).toBe(0);
  });

  it("turning reduced motion on halfway ends the pulse and stops the loop", () => {
    const scheduler = new FakeScheduler();
    const { result, rerender } = renderHook(
      ({ reduced }) => useKeyPulse({ scheduler, reducedMotion: reduced }),
      { initialProps: { reduced: false } },
    );
    act(() => result.current[1]());
    expect(result.current[0]).toBe(true);

    rerender({ reduced: true });

    expect(result.current[0]).toBe(false);
    expect(scheduler.pending).toBe(0);
  });

  it("unmounting cancels the frame request", () => {
    const { pulse, scheduler, unmount } = mount();
    pulse();
    expect(scheduler.pending).toBe(1);

    unmount();

    expect(scheduler.pending).toBe(0);
  });
});
