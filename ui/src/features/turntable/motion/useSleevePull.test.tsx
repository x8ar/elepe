import { act, renderHook } from "@testing-library/react";

import type { Rect } from "../scene/layout";
import { closingSteps, sleeveSteps } from "./sleeveSteps";
import { FRAME_MS } from "./transitions";
import type { SleeveStep } from "./sleeveSteps";
import { useSleevePull } from "./useSleevePull";
import type { Scheduler } from "./useMotion";

const cover: Rect = { x: 104, y: 209, w: 82, h: 82 };
const overlay: Rect = { x: 10, y: 64, w: 180, h: 170 };

/** A clock and a frame loop the test turns by hand, a whole frame at a time. */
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

  /** Moves the clock on (by one step of the pull-out unless told otherwise) and runs the loop once. */
  frame(ms = FRAME_MS) {
    this.time += ms;
    const [id, callback] = [...this.callbacks][0] ?? [];
    if (id === undefined || callback === undefined) return;
    this.callbacks.delete(id);
    callback(this.time);
  }
}

function mount(open: boolean, reducedMotion = false) {
  const scheduler = new FakeScheduler();
  const seen: (SleeveStep | null)[] = [];
  const hook = renderHook(
    ({ isOpen, reduced }) => {
      const pull = useSleevePull(isOpen, cover, overlay, { reducedMotion: reduced, scheduler });
      // A render that React runs again for a change of state shows the same step twice.
      if (seen.at(-1) !== pull) seen.push(pull);
      return pull;
    },
    { initialProps: { isOpen: open, reduced: reducedMotion } },
  );
  const run = () => {
    while (scheduler.pending > 0) act(() => scheduler.frame());
  };
  return { scheduler, seen, run, ...hook };
}

describe("useSleevePull", () => {
  it("rests closed with no loop", () => {
    const { result, scheduler } = mount(false);

    expect(result.current).toBeNull();
    expect(scheduler.pending).toBe(0);
  });

  it("starts open with the back already in place", () => {
    const { result, scheduler } = mount(true);

    expect(result.current).toBeNull();
    expect(scheduler.pending).toBe(0);
  });

  it("plays every step but the last, which is the sleeve back itself, in order", () => {
    const { scheduler, seen, rerender, result } = mount(false);

    rerender({ isOpen: true, reduced: false });
    while (scheduler.pending > 0) act(() => scheduler.frame());

    expect(seen.filter((step) => step !== null)).toEqual(sleeveSteps(cover, overlay).slice(0, -1));
    expect(result.current).toBeNull();
    expect(scheduler.pending).toBe(0);
  });

  it("advances one step per 1/12 s, not per frame of the loop", () => {
    const { scheduler, rerender, result } = mount(false);

    rerender({ isOpen: true, reduced: false });
    const first = result.current;
    expect(first).toEqual(sleeveSteps(cover, overlay)[0]);
    // Half a step later the loop runs but the picture is the same.
    act(() => scheduler.frame(FRAME_MS / 2));
    expect(result.current).toEqual(first);

    act(() => scheduler.frame(FRAME_MS / 2));
    expect(result.current).toEqual(sleeveSteps(cover, overlay)[1]);
  });

  it("closing plays the opening backwards and then lets go of the sleeve", () => {
    const { scheduler, seen, rerender, result } = mount(true);
    seen.length = 0;

    rerender({ isOpen: false, reduced: false });
    while (scheduler.pending > 0) act(() => scheduler.frame());

    expect(seen.filter((step) => step !== null)).toEqual(closingSteps(cover, overlay).slice(1));
    expect(result.current).toBeNull();
    expect(scheduler.pending).toBe(0);
  });

  describe("reversing from the current step", () => {
    // Every step the sleeve shows on the way out; the last of `sleeveSteps` is the back at rest.
    const out = sleeveSteps(cover, overlay).slice(0, -1);

    /** Opens, lets `count` more steps play (the first shows at once) and returns the harness. */
    function openedTo(count: number) {
      const harness = mount(false);
      harness.rerender({ isOpen: true, reduced: false });
      for (let done = 0; done < count; done++) act(() => harness.scheduler.frame());
      return harness;
    }

    it("closing halfway plays the steps before the current one, each once, then rests", () => {
      const { scheduler, seen, rerender, result } = openedTo(5);
      expect(result.current).toEqual(out[5]);
      seen.length = 0;

      rerender({ isOpen: false, reduced: false });
      expect(result.current).toEqual(out[4]);
      while (scheduler.pending > 0) act(() => scheduler.frame());

      expect(seen.filter((step) => step !== null)).toEqual([out[4], out[3], out[2], out[1], out[0]]);
      expect(result.current).toBeNull();
      expect(scheduler.pending).toBe(0);
    });

    it("keeps one step per 1/12 s from the moment of the reversal", () => {
      const { scheduler, rerender, result } = openedTo(3);

      act(() => scheduler.frame(FRAME_MS / 2));
      rerender({ isOpen: false, reduced: false });
      expect(result.current).toEqual(out[2]);
      act(() => scheduler.frame(FRAME_MS / 2));
      expect(result.current).toEqual(out[2]);
      act(() => scheduler.frame(FRAME_MS / 2));
      expect(result.current).toEqual(out[1]);
    });

    it("closing on the first step puts the sleeve back in the bay at once", () => {
      const { scheduler, rerender, result } = openedTo(0);
      expect(result.current).toEqual(out[0]);

      rerender({ isOpen: false, reduced: false });

      expect(result.current).toBeNull();
      expect(scheduler.pending).toBe(0);
    });

    it("opening again halfway of a close goes forward from the current step", () => {
      const { scheduler, seen, rerender, result } = mount(true);
      rerender({ isOpen: false, reduced: false });
      act(() => scheduler.frame());
      act(() => scheduler.frame());
      expect(result.current).toEqual(out[5]);
      seen.length = 0;

      rerender({ isOpen: true, reduced: false });
      expect(result.current).toEqual(out[6]);
      while (scheduler.pending > 0) act(() => scheduler.frame());

      expect(seen.filter((step) => step !== null)).toEqual([out[6], out[7]]);
      expect(result.current).toBeNull();
    });
  });

  it("reduced motion shows no intermediate step, either way", () => {
    const { scheduler, seen, rerender, result } = mount(false, true);

    rerender({ isOpen: true, reduced: true });
    expect(result.current).toBeNull();
    rerender({ isOpen: false, reduced: true });
    expect(result.current).toBeNull();

    expect(seen.every((step) => step === null)).toBe(true);
    expect(scheduler.pending).toBe(0);
  });

  it("snaps to the end when reduced motion is turned on halfway", () => {
    const { scheduler, rerender, result } = mount(false);

    rerender({ isOpen: true, reduced: false });
    expect(result.current).not.toBeNull();
    rerender({ isOpen: true, reduced: true });

    expect(result.current).toBeNull();
    expect(scheduler.pending).toBe(0);
  });

  it("stops the loop when the view goes away", () => {
    const { scheduler, rerender, unmount } = mount(false);

    rerender({ isOpen: true, reduced: false });
    expect(scheduler.pending).toBe(1);
    unmount();

    expect(scheduler.pending).toBe(0);
  });
});
