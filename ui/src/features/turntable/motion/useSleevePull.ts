import { useEffect, useMemo, useState } from "react";

import type { Rect } from "../scene/layout";
import { browserScheduler } from "./motionEngine";
import { sleeveSteps, type SleeveStep } from "./sleeveSteps";
import { FRAME_MS } from "./transitions";
import { usePrefersReducedMotion, type UseMotionOptions } from "./useMotion";

/** Where the sleeve is on its way out and back: the step on screen, and where this run began. */
interface Pull {
  open: boolean;
  /**
   * The position this run started from, counted in the steps of the way out:
   * -1 is the cover in the bay and the number of steps is the back at rest.
   */
  base: number;
  /** The step on screen, or null while the sleeve is at rest. */
  at: number | null;
}

/**
 * Plays the pull-out of the sleeve from `from` (the cover in the bay) to `to`
 * (the overlay) when `open` turns true, and the same frames backwards when it
 * turns false, on the scene's own clock and frame loop at 12 frames a second
 * (`Scheduler`, `FRAME_MS`). It returns the frame to draw while the sleeve
 * moves, and null when it is at rest (the real back of the sleeve when `open`,
 * nothing when not): the last frame of the opening is the back itself, so it
 * is not a step. A change of `open` halfway reverses the motion from the step
 * on screen, one step per 1/12 s from that moment, never from the end. Reduced
 * motion, from the system or `options.reducedMotion`, skips every step. Unlike
 * the scene's frame, a step is a render: the sleeve is a mounted box, and it
 * changes about a dozen times in all.
 */
export function useSleevePull(
  open: boolean,
  from: Rect,
  to: Rect,
  options: UseMotionOptions = {},
): SleeveStep | null {
  const prefersReduced = usePrefersReducedMotion();
  const reduced = options.reducedMotion ?? prefersReduced;
  const [scheduler] = useState(() => options.scheduler ?? browserScheduler);

  // The last step of the opening is the back and the first of the closing is
  // the same box: both are the sleeve back itself, which the view renders.
  const out = useMemo(
    () => sleeveSteps(from, to).filter((step) => step.phase !== "show"),
    [from, to],
  );
  const [pull, setPull] = useState<Pull>({ open, base: open ? out.length : -1, at: null });

  // A change of `open` starts the sequence in the same render, so nothing is
  // drawn at rest in between; reduced motion never starts one. The first step
  // of a run is the one next to where it began, in the direction it goes.
  let current = pull;
  if (pull.open !== open) {
    const base = pull.at ?? (pull.open ? out.length : -1);
    const first = base + (open ? 1 : -1);
    current = { open, base, at: reduced || first < 0 || first >= out.length ? null : first };
    setPull(current);
  } else if (reduced && pull.at !== null) {
    current = { ...pull, at: null };
    setPull(current);
  }

  const { base } = current;
  const moving = current.at !== null;
  useEffect(() => {
    if (!moving || reduced) return;
    // The first step is already on screen: the loop moves on from it.
    const start = scheduler.now();
    const direction = open ? 1 : -1;
    let shown = base + direction;
    let handle = 0;
    const frame = (now: number) => {
      // The epsilon keeps a frame that lands exactly on a step from reading as the one before.
      const elapsed = Math.max(0, Math.floor((now - start) / FRAME_MS + 1e-9));
      const index = base + direction * (1 + elapsed);
      if (index < 0 || index >= out.length) {
        setPull({ open, base, at: null });
        return;
      }
      if (index !== shown) {
        shown = index;
        setPull({ open, base, at: index });
      }
      handle = scheduler.request(frame);
    };
    handle = scheduler.request(frame);
    return () => scheduler.cancel(handle);
  }, [moving, open, base, reduced, out, scheduler]);

  return reduced || current.at === null ? null : (out[current.at] ?? null);
}
