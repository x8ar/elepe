import { useEffect, useLayoutEffect, useState } from "react";
import type { Rect } from "../scene/layout";
import type { TurntableViewState } from "../turntableState";
import { MotionEngine, browserScheduler, type MotionFrame, type Scheduler } from "./motionEngine";

export type { MotionFrame, Scheduler };

const REDUCED_MOTION = "(prefers-reduced-motion: reduce)";

const reducedQuery = (): MediaQueryList | null =>
  typeof window !== "undefined" && typeof window.matchMedia === "function"
    ? window.matchMedia(REDUCED_MOTION)
    : null;

/** Whether the listener asked the system for less motion; follows changes. */
export function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState(() => reducedQuery()?.matches ?? false);
  useEffect(() => {
    const query = reducedQuery();
    if (query === null) return;
    const sync = () => setReduced(query.matches);
    sync();
    query.addEventListener("change", sync);
    return () => query.removeEventListener("change", sync);
  }, []);
  return reduced;
}

export interface UseMotionOptions {
  /** Overrides the system setting (tests, a settings switch). */
  reducedMotion?: boolean;
  /** The clock and frame loop; read once, when the hook first runs. */
  scheduler?: Scheduler;
  /**
   * Whether a flip, a disc change or a swing may start, and a load go on from its hold: the record's data
   * is there and the sleeve is back in the bay. Until then the first three are held and a load waits at its
   * hold. Defaults to true.
   */
  ready?: boolean;
  /**
   * The crate cover rect in art pixels (`crateCoverRect`), where a load's cover starts and an eject's ends.
   * Without it the cover has nowhere to travel from and stays on the bay.
   */
  origin?: Rect;
}

/** What the scene reads: a frame mutated in place and a way to hear about each write. */
export interface Motion {
  /** Always the same object; its fields change as frames are written. */
  frame: MotionFrame;
  subscribe: (listener: () => void) => () => void;
  /** Whether a sequence plays or waits to start, with a way to hear when that changes. */
  busy: { get: () => boolean; subscribe: (listener: () => void) => () => void };
  /** Whether a load, an eject or a disc change runs (or a disc change is held), with a way to hear when that changes (R3-8). */
  tripping: { get: () => boolean; subscribe: (listener: () => void) => () => void };
}

/**
 * Animates the scene from the turntable state: one frame loop that runs only
 * while something moves (a sequence, the platter ramping or turning), writing
 * into `frame` without re-rendering. Progress comes from `estimatePosition` on
 * the clock the store stamps its snapshots with. With reduced motion there is
 * no loop: each state shows its final frame and the label stays still. The
 * store is only read.
 */
export function useMotion(state: TurntableViewState, options: UseMotionOptions = {}): Motion {
  const prefersReduced = usePrefersReducedMotion();
  const reduced = options.reducedMotion ?? prefersReduced;
  const [engine] = useState(() => new MotionEngine(options.scheduler ?? browserScheduler));

  const ready = options.ready ?? true;
  const { x, y, w, h } = options.origin ?? { x: undefined, y: undefined, w: undefined, h: undefined };
  // A layout effect, so a sequence that has to play (an eject, with the shelf waiting
  // for it) is known before the screen is painted.
  useLayoutEffect(() => {
    const origin = x === undefined || y === undefined || w === undefined || h === undefined ? undefined : { x, y, w, h };
    engine.update(state, reduced, ready, origin);
  }, [engine, state, reduced, ready, x, y, w, h]);
  useEffect(() => () => engine.dispose(), [engine]);

  return { frame: engine.frame, subscribe: engine.subscribe, busy: engine.busyState, tripping: engine.trippingState };
}
