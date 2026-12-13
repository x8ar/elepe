import { useCallback, useEffect, useRef, useState } from "react";

import { browserScheduler } from "./motionEngine";
import { FRAME_MS } from "./transitions";
import { usePrefersReducedMotion, type UseMotionOptions } from "./useMotion";

/** How long a pulse lasts, in frames of the step clock. */
const PULSE_FRAMES = 2;

/** The least time between the starts of two pulses: never more than three in a second. */
const MIN_GAP_MS = 1000 / 3;

/**
 * A short flash of a key's pressed frame, to point at it (R2-D7): `pulsing` is
 * true for 2 frames of the 12 fps step clock after `pulse()`. A pulse asked while
 * one runs changes nothing, and one asked less than 1/3 s after the last started
 * is skipped, so a held-down press cannot strobe (never more than three a second).
 * Reduced motion, from the system or `options.reducedMotion`, never starts one.
 * The loop is the scene's own `Scheduler`; unmounting cancels its request.
 */
export function useKeyPulse(options: UseMotionOptions = {}): [boolean, () => void] {
  const prefersReduced = usePrefersReducedMotion();
  const reduced = options.reducedMotion ?? prefersReduced;
  const [scheduler] = useState(() => options.scheduler ?? browserScheduler);
  const [pulsing, setPulsing] = useState(false);
  const handle = useRef<number | null>(null);
  const lastStart = useRef(-Infinity);

  const cancel = useCallback(() => {
    if (handle.current !== null) scheduler.cancel(handle.current);
    handle.current = null;
  }, [scheduler]);

  const pulse = useCallback(() => {
    if (reduced || handle.current !== null) return;
    const start = scheduler.now();
    if (start - lastStart.current < MIN_GAP_MS) return;
    lastStart.current = start;
    setPulsing(true);
    const frame = (now: number) => {
      // The epsilon keeps a frame that lands exactly on the end from reading as the one before.
      if ((now - start) / FRAME_MS + 1e-9 >= PULSE_FRAMES) {
        handle.current = null;
        setPulsing(false);
        return;
      }
      handle.current = scheduler.request(frame);
    };
    handle.current = scheduler.request(frame);
  }, [reduced, scheduler]);

  // Turning reduced motion on halfway ends the pulse; unmounting cancels the request.
  if (reduced && pulsing) setPulsing(false);
  useEffect(() => {
    if (reduced) cancel();
  }, [reduced, cancel]);
  useEffect(() => cancel, [cancel]);

  return [pulsing, pulse];
}
