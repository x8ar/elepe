import type { Rect } from "../scene/layout";

/** Where the sleeve is in its pull-out: growing out of the bay, turning over, or shown. */
export type SleevePhase = "grow" | "turn" | "show";

/** One frame of the pull-out: the box the sleeve fills and which face of it is showing. */
export interface SleeveStep {
  rect: Rect;
  /** The cover (front) or the back of the sleeve. */
  face: "front" | "back";
  phase: SleevePhase;
  /** The step's place on the way out, from 0. It keeps it on the way back. */
  index: number;
}

/**
 * The lines behind the sleeve back: none, one row in four (interlaced), one row in two, or `held`: one row in two with
 * the bay clear, while the sleeve is back in it and an eject's own lines are awaited (`useSleeveLines`).
 */
export type LineLevel = "none" | "half" | "whole" | "held";

/**
 * The level of the step on screen. `step` is its index on the way out, null at rest; `out` is whether the sleeve is out
 * of the bay. The first step out, which is the last one back, is interlaced.
 */
export function linesFor(step: number | null, out: boolean): Exclude<LineLevel, "held"> {
  if (!out) return "none";
  return step === 0 ? "half" : "whole";
}

/** Frames the sleeve takes to grow from the bay to the overlay. */
export const GROW_FRAMES = 4;

/**
 * The width of the sleeve through the turn, as a share of the overlay: it
 * squeezes toward its edge showing the front, then widens showing the back.
 */
const SQUEEZE = [0.5, 0.1] as const;

/** The narrowest the sleeve gets, in art pixels: a sliver, never nothing. */
const EDGE = 2;

const smoothstep = (t: number): number => t * t * (3 - 2 * t);

const lerp = (from: number, to: number, t: number): number => Math.round(from + (to - from) * t);

/** The overlay squeezed to `share` of its width, centred, in whole art pixels. */
function squeezed(to: Rect, share: number): Rect {
  const w = Math.min(to.w, Math.max(EDGE, Math.round(to.w * share)));
  return { x: to.x + Math.floor((to.w - w) / 2), y: to.y, w, h: to.h };
}

/**
 * The frames of the sleeve being pulled out, at 12 frames a second: it grows
 * from `from` (the cover in the bay) to `to` (the overlay) in whole art pixels,
 * turns on the spot by squeezing to its edge and widening again, then shows
 * its back. The first frame after `from` is the first step, because `from` is
 * already on screen; the last is the overlay itself. Reduced motion plays none
 * of it. Closing is the same frames in reverse (`closingSteps`).
 */
export function sleeveSteps(from: Rect, to: Rect): SleeveStep[] {
  const grow: Omit<SleeveStep, "index">[] = Array.from({ length: GROW_FRAMES }, (_, index) => {
    const t = smoothstep((index + 1) / GROW_FRAMES);
    return {
      rect: {
        x: lerp(from.x, to.x, t),
        y: lerp(from.y, to.y, t),
        w: lerp(from.w, to.w, t),
        h: lerp(from.h, to.h, t),
      },
      face: "front",
      phase: "grow",
    };
  });
  const turn: Omit<SleeveStep, "index">[] = [
    ...SQUEEZE.map((share): Omit<SleeveStep, "index"> => ({ rect: squeezed(to, share), face: "front", phase: "turn" })),
    ...[...SQUEEZE].reverse().map((share): Omit<SleeveStep, "index"> => ({ rect: squeezed(to, share), face: "back", phase: "turn" })),
  ];
  const show: Omit<SleeveStep, "index"> = { rect: to, face: "back", phase: "show" };
  return [...grow, ...turn, show].map((step, index) => ({ ...step, index }));
}

/** The pull-out played backwards: the back, the turn, then the sleeve shrinking into the bay. */
export function closingSteps(from: Rect, to: Rect): SleeveStep[] {
  return sleeveSteps(from, to).reverse();
}
