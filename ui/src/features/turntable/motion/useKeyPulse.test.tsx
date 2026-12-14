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

  it("a pulse is two flashes: 2 frames pressed, 2 released, 2 pressed, then it ends", () => {
    const { pulsing, pulse, scheduler } = mount();

    pulse();
    const seen = [pulsing()];
    for (let frame = 1; frame <= 6; frame += 1) {
      act(() => scheduler.frame());
      seen.push(pulsing());
    }

    // Frames 0 and 1 pressed, 2 and 3 released, 4 and 5 pressed, and frame 6 is the end.
    expect(seen).toEqual([true, true, false, false, true, true, false]);
    expect(scheduler.pending).toBe(0);
  });

  it("a frame that lands halfway keeps the phase it is in", () => {
    const { pulsing, pulse, scheduler } = mount();

    pulse();
    act(() => scheduler.frame(FRAME_MS * 1.5));
    expect(pulsing()).toBe(true);
    act(() => scheduler.frame(FRAME_MS));
    expect(pulsing()).toBe(false);
    act(() => scheduler.frame(FRAME_MS * 1.5));
    expect(pulsing()).toBe(true);
    act(() => scheduler.frame(FRAME_MS * 1.5));
    expect(pulsing()).toBe(true);
    act(() => scheduler.frame(FRAME_MS));
    expect(pulsing()).toBe(false);
    expect(scheduler.pending).toBe(0);
  });

  it("a press while pressed restarts the double pulse from there, on the one loop", () => {
    const { pulsing, pulse, scheduler } = mount();
    pulse();
    act(() => scheduler.frame());
    expect(pulsing()).toBe(true);

    pulse();
    expect(scheduler.pending).toBe(1);
    const seen: boolean[] = [];
    for (let frame = 1; frame <= 6; frame += 1) {
      act(() => scheduler.frame());
      seen.push(pulsing());
    }

    // The restart ran 6 frames from its own start, not 5 from the first press.
    expect(seen).toEqual([true, false, false, true, true, false]);
    expect(scheduler.pending).toBe(0);
  });

  it("a press while released presses at once and runs the double pulse again", () => {
    const { pulsing, pulse, scheduler } = mount();
    pulse();
    act(() => scheduler.frame());
    act(() => scheduler.frame());
    expect(pulsing()).toBe(false);

    pulse();
    expect(pulsing()).toBe(true);
    const seen: boolean[] = [];
    for (let frame = 1; frame <= 6; frame += 1) {
      act(() => scheduler.frame());
      seen.push(pulsing());
    }

    expect(seen).toEqual([true, false, false, true, true, false]);
    expect(scheduler.pending).toBe(0);
  });

  it("a press that would make a fourth flash inside a second is ignored, and one that makes the third runs", () => {
    const { pulsing, pulse, scheduler } = mount();
    pulse();
    for (let frame = 1; frame <= 6; frame += 1) act(() => scheduler.frame());
    expect(pulsing()).toBe(false);

    // Flashes began at 0 and 1/3 s: another pair at 1/2 s would put four in under a second.
    pulse();
    expect(pulsing()).toBe(false);
    expect(scheduler.pending).toBe(0);

    // At 2/3 s the fourth flash would begin a full second after the first.
    scheduler.time = 2000 / 3 - 1;
    pulse();
    expect(pulsing()).toBe(false);
    scheduler.time = 2000 / 3;
    pulse();
    expect(pulsing()).toBe(true);
  });

  it("never more than three flashes in any second, however fast and however it is asked", () => {
    for (const gap of [FRAME_MS / 2, FRAME_MS, FRAME_MS * 3, FRAME_MS * 5, FRAME_MS * 8, FRAME_MS * 12]) {
      const { result, scheduler } = mount();
      const flashes: number[] = [];
      let was = false;
      const sample = () => {
        if (result.current[0] && !was) flashes.push(scheduler.time);
        was = result.current[0];
      };
      for (let at = 0; at < 6000; at += FRAME_MS / 2) {
        if (Math.round(at / (FRAME_MS / 2)) % Math.round(gap / (FRAME_MS / 2)) === 0) {
          act(() => result.current[1]());
          sample();
        }
        act(() => scheduler.frame(FRAME_MS / 2));
        sample();
      }

      expect(flashes.length).toBeGreaterThan(0);
      flashes.forEach((start, index) => {
        const inSecond = flashes.filter((at) => at >= start && at - start < 1000 - 1e-3);
        expect(inSecond.length, `gap ${gap}, from ${start} (#${index})`).toBeLessThanOrEqual(3);
      });
    }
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
