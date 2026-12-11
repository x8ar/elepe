import { useEffect, useMemo, useState } from "react";

import type { Rect } from "../scene/layout";
import { browserScheduler } from "./motionEngine";
import { closingSteps, sleeveSteps, type SleeveStep } from "./sleeveSteps";
import { FRAME_MS } from "./transitions";
import { usePrefersReducedMotion, type UseMotionOptions } from "./useMotion";

/**
 * Plays the pull-out of the sleeve from `from` (the cover in the bay) to `to`
 * (the overlay) when `open` turns true, and the same frames backwards when it
 * turns false, on the scene's own clock and frame loop at 12 frames a second
 * (`Scheduler`, `FRAME_MS`). It returns the frame to draw while the sleeve
 * moves, and null when it is at rest (the real back of the sleeve when `open`,
 * nothing when not): the last frame of the opening is the back itself, so it
 * is not a step. Reduced motion, from the system or `options.reducedMotion`,
 * skips every step. Unlike the scene's frame, a step is a render: the sleeve
 * is a mounted box, and it changes about a dozen times in all.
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
  const [pull, setPull] = useState<{ open: boolean; step: SleeveStep | null }>({
    open,
    step: null,
  });

  // The last step of the opening is the back and the first of the closing is
  // the same box: both are the sleeve back itself, which the view renders.
  const steps = useMemo(
    () =>
      (open ? sleeveSteps(from, to) : closingSteps(from, to)).filter((step) => step.phase !== "show"),
    [open, from, to],
  );

  // A change of `open` starts the sequence in the same render, so nothing is
  // drawn at rest in between; reduced motion never starts one.
  if (pull.open !== open) setPull({ open, step: reduced ? null : (steps[0] ?? null) });
  else if (reduced && pull.step !== null) setPull({ open, step: null });

  const moving = pull.step !== null;
  useEffect(() => {
    if (!moving || reduced) return;
    // The first step is already on screen: the loop moves on from it.
    const start = scheduler.now();
    let shown = 0;
    let handle = 0;
    const frame = (now: number) => {
      // The epsilon keeps a frame that lands exactly on a step from reading as the one before.
      const index = Math.max(0, Math.floor((now - start) / FRAME_MS + 1e-9));
      const step = steps[index];
      if (step === undefined) {
        setPull({ open, step: null });
        return;
      }
      if (index !== shown) {
        shown = index;
        setPull({ open, step });
      }
      handle = scheduler.request(frame);
    };
    handle = scheduler.request(frame);
    return () => scheduler.cancel(handle);
  }, [moving, open, reduced, steps, scheduler]);

  return reduced ? null : pull.step;
}
