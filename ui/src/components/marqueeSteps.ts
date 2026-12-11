/** Time between two marquee steps: 20 steps a second. */
export const MARQUEE_STEP_MS = 50;

/** How long the text rests at the start of each pass. */
export const MARQUEE_PAUSE_MS = 1500;

/** The least empty space, in art pixels, between the end of the text and its repeat. */
export const MARQUEE_MIN_GAP = 8;

/**
 * How many one-art-pixel steps make one pass of a text `content` art pixels
 * wide: its width plus the gap to its repeat, rounded up so the repeat lands on
 * the place the text started from.
 */
export function passSteps(content: number): number {
  return Math.ceil(content + MARQUEE_MIN_GAP);
}

/**
 * The offset, in whole art pixels, `elapsedMs` after a marquee started: it
 * rests at 0 for `MARQUEE_PAUSE_MS`, moves one art pixel every
 * `MARQUEE_STEP_MS` for `steps` steps, then begins again with the pause.
 */
export function marqueeOffset(elapsedMs: number, steps: number): number {
  const cycle = MARQUEE_PAUSE_MS + steps * MARQUEE_STEP_MS;
  const into = elapsedMs % cycle;
  return into < MARQUEE_PAUSE_MS ? 0 : Math.floor((into - MARQUEE_PAUSE_MS) / MARQUEE_STEP_MS);
}
