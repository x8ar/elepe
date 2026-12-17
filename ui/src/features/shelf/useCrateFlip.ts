import { useEffect, useMemo, useState } from "react";

import { browserScheduler } from "../turntable/motion/motionEngine";
import { FRAME_MS } from "../turntable/motion/transitions";
import { usePrefersReducedMotion, type UseMotionOptions } from "../turntable/motion/useMotion";
import { crateFlip, FLIP_FRAMES, type FlipFrame } from "./crateFlip";

/** A flip the crate was asked for: from one album's index to another's. Every press makes a new one, with a new `seq`. */
export interface CrateFlipRequest {
  from: number;
  to: number;
  seq: number;
}

/** The frame on screen: which of the six it is, what it draws and between which albums. */
export interface CrateFlipRun {
  step: number;
  frame: FlipFrame;
  from: number;
  to: number;
}

interface Run {
  /** The last request taken up, whether or not it played, so that none is taken twice. */
  seq: number;
  /** The step on screen, or null at rest. */
  at: number | null;
  /** The request that is playing. */
  request: CrateFlipRequest | null;
}

/**
 * Plays the six frames of a crate flip on the scene's own clock and frame loop at 12 frames a second (`Scheduler`,
 * `FRAME_MS`), as `useSleevePull` does the pull-out: a step is a render, the sleeves being mounted boxes, and it changes
 * about six times in all. It returns the frame to draw, and null at rest, when the crate shows its album as it is.
 *
 * A new request starts the first frame in the same render, so nothing is drawn at rest in between. A request that comes
 * while a flip is playing cuts it at once and plays no other (the crate rests on the latest target: no queue), and so does
 * a request of null, which is the album changing from outside, as a trip's return does. Reduced motion plays nothing: the
 * final frame at once. A request that is there at mount, or that has been taken up already, starts nothing.
 */
export function useCrateFlip(
  request: CrateFlipRequest | null,
  picture: number,
  options: UseMotionOptions = {},
): CrateFlipRun | null {
  const prefersReduced = usePrefersReducedMotion();
  const reduced = options.reducedMotion ?? prefersReduced;
  const [scheduler] = useState(() => options.scheduler ?? browserScheduler);
  const frames = useMemo(() => ({ next: crateFlip("next", picture), previous: crateFlip("previous", picture) }), [picture]);
  const [run, setRun] = useState<Run>(() => ({ seq: request?.seq ?? -1, at: null, request: null }));

  // A request starts the sequence in the same render, so nothing is drawn at rest in between. One that comes while a flip
  // is playing only cuts it; reduced motion, or no request, stops it.
  let current = run;
  if (request !== null && request.seq !== run.seq) {
    const plays = !reduced && run.at === null;
    current = { seq: request.seq, at: plays ? 0 : null, request: plays ? request : null };
    setRun(current);
  } else if (run.at !== null && (request === null || reduced)) {
    current = { seq: run.seq, at: null, request: null };
    setRun(current);
  }

  const { seq } = current;
  const moving = current.at !== null;
  useEffect(() => {
    if (!moving) return;
    // The first step is already on screen: the loop moves on from it, one step per tick.
    const start = scheduler.now();
    let shown = 0;
    let handle = 0;
    const frame = (now: number) => {
      // The epsilon keeps a frame that lands exactly on a step from reading as the one before.
      const index = Math.max(0, Math.floor((now - start) / FRAME_MS + 1e-9));
      if (index >= FLIP_FRAMES) {
        setRun((before) => ({ seq: before.seq, at: null, request: null }));
        return;
      }
      if (index !== shown) {
        shown = index;
        setRun((before) => (before.seq === seq ? { ...before, at: index } : before));
      }
      handle = scheduler.request(frame);
    };
    handle = scheduler.request(frame);
    return () => scheduler.cancel(handle);
  }, [moving, seq, scheduler]);

  const { at } = current;
  const playing = current.request;
  if (at === null || playing === null) return null;
  const direction = playing.to > playing.from ? "next" : "previous";
  return { step: at, frame: frames[direction][at]!, from: playing.from, to: playing.to };
}
