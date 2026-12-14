import { useCallback, useEffect, useRef, useState } from "react";

import { browserScheduler } from "./motionEngine";
import { FRAME_MS } from "./transitions";
import { usePrefersReducedMotion, type UseMotionOptions } from "./useMotion";

/** A pulse is two flashes: pressed for 2 frames, released for 2, pressed for 2 (6 frames, 0.5 s at 12 fps). */
const FLASH_FRAMES = 2;
const SECOND_FLASH_AT = 2 * FLASH_FRAMES;
const PULSE_FRAMES = 3 * FLASH_FRAMES;

/** No more than this many flashes may begin inside any one second. */
const MAX_FLASHES = 3;
const WINDOW_MS = 1000;

/** Whether the key is drawn pressed this many frames after a pulse began. */
function pressedAt(frames: number): boolean {
  return frames < FLASH_FRAMES || (frames >= SECOND_FLASH_AT && frames < PULSE_FRAMES);
}

/** Whether these flash starts keep to the limit: a fourth never begins within a second of the first. */
function withinLimit(starts: number[]): boolean {
  const sorted = [...starts].sort((a, b) => a - b);
  // A float epsilon keeps four starts exactly one second apart from reading as under it.
  return sorted.every((start, i) => {
    const fourth = sorted[i + MAX_FLASHES];
    return fourth === undefined || fourth - start >= WINDOW_MS - 1e-6;
  });
}

/**
 * A double flash of a key's pressed frame, to point at it (R2-D7): `pulsing` is
 * true for 2 frames of the 12 fps step clock after `pulse()`, false for 2, true
 * for 2 again. A pulse asked while one runs restarts it from that moment (the
 * key stays pressed if it is pressed, and the pattern runs again in full)
 * instead of stacking a second loop. A press that would begin a fourth flash
 * within a second of the first of any three is ignored, so a held-down press
 * cannot strobe (never more than three flashes a second).
 * Reduced motion, from the system or `options.reducedMotion`, never starts one.
 * The loop is the scene's own `Scheduler`; unmounting cancels its request.
 */
export function useKeyPulse(options: UseMotionOptions = {}): [boolean, () => void] {
  const prefersReduced = usePrefersReducedMotion();
  const reduced = options.reducedMotion ?? prefersReduced;
  const [scheduler] = useState(() => options.scheduler ?? browserScheduler);
  const [pulsing, setPulsing] = useState(false);
  const handle = useRef<number | null>(null);
  /** When the running pulse began, and the starts of the flashes it has shown or still owes. */
  const began = useRef(0);
  const flashes = useRef<number[]>([]);

  const cancel = useCallback(() => {
    if (handle.current !== null) scheduler.cancel(handle.current);
    handle.current = null;
  }, [scheduler]);

  const pulse = useCallback(() => {
    if (reduced) return;
    const now = scheduler.now();
    const running = handle.current !== null;
    const pressed = running && pressedAt((now - began.current) / FRAME_MS + 1e-9);
    // A restart replaces the second flash that is still owed; a press in a pressed frame joins that flash.
    const kept = flashes.current.filter((start) => start <= now && start > now - WINDOW_MS);
    const added = pressed ? [now + SECOND_FLASH_AT * FRAME_MS] : [now, now + SECOND_FLASH_AT * FRAME_MS];
    if (!withinLimit([...kept, ...added])) return;
    flashes.current = [...kept, ...added];
    began.current = now;
    setPulsing(true);
    if (running) return;
    const frame = (at: number) => {
      // The epsilon keeps a frame that lands exactly on a boundary from reading as the one before.
      const frames = (at - began.current) / FRAME_MS + 1e-9;
      if (frames >= PULSE_FRAMES) {
        handle.current = null;
        setPulsing(false);
        return;
      }
      setPulsing(pressedAt(frames));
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
