import { useEffect, useState } from "react";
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
}

/** What the scene reads: a frame mutated in place and a way to hear about each write. */
export interface Motion {
  /** Always the same object; its fields change as frames are written. */
  frame: MotionFrame;
  subscribe: (listener: () => void) => () => void;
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

  useEffect(() => {
    engine.update(state, reduced);
  }, [engine, state, reduced]);
  useEffect(() => () => engine.dispose(), [engine]);

  return { frame: engine.frame, subscribe: engine.subscribe };
}
