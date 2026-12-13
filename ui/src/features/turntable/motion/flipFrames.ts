import type { Squash } from "./transitions";

/**
 * Where each frame of the `flip` sheet is (R2-D8), as the generator lays it out: the record squashed to
 * 70 % and to 35 % (frames 0 and 1), the edge (2), the lift shadows under 100 %, 70 %, 35 % and the edge
 * (3 to 6) and the four sheen frames squashed to 70 % (7 to 10) and to 35 % (11 to 14). A test reads the
 * generator's own layout and the built sheet, so the two cannot drift.
 */
const BODY = 0;
const EDGE = 2;
const SHADOW = 3;
const SHEEN = 7;
const SHEEN_FRAMES = 4;

/** The squash widths that have art, in the order of the `rings-squash` frames and the sheen overlays. */
export const SQUASH_STEPS = [70, 35] as const;
export type SquashStep = (typeof SQUASH_STEPS)[number];

/** The width index of a squash step: 0 for 70 %, 1 for 35 % (the `widthIndex` of `ringSquashFrame`). */
export const squashIndex = (width: SquashStep): 0 | 1 => (width === 70 ? 0 : 1);

/** The squashed body at a width, or the edge: the record sheet's own canvas squashed, lit like it. */
export const flipBodyFrame = (width: SquashStep | "edge"): number =>
  width === "edge" ? EDGE : BODY + squashIndex(width);

/** The shadow under the raised record at a width, as wide as the body it sits under. */
export const flipShadowFrame = (width: Squash["width"]): number =>
  SHADOW + (width === 100 ? 0 : width === "edge" ? SQUASH_STEPS.length + 1 : 1 + squashIndex(width));

/** The sheen frame in effect (0 to 3) squashed to a width: it stands in for the `sheen` layer there. */
export const flipSheenFrame = (width: SquashStep, sheen: number): number =>
  SHEEN + squashIndex(width) * SHEEN_FRAMES + sheen;
