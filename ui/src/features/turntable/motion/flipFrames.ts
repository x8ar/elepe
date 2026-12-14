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

/**
 * The frame of the `label-ring` sheet, and so of the label's clip, for a width: the ring as it is (0), then
 * squashed to 70 % (1) and 35 % (2). The edge has none: the label and its ring are hidden there.
 */
export const labelRingFrame = (width: 100 | SquashStep): 0 | 1 | 2 => (width === 100 ? 0 : width === 70 ? 1 : 2);

/** How much of its width the vector label keeps: the body's own factor (70 % is 0.7), whole at 100 %. */
export const labelFactor = (width: 100 | SquashStep): number => width / 100;

/**
 * How far the label moves across, in art pixels, so that its middle sits on the middle of the squashed hole.
 * The squashed bodies, rings and rings of the label have an even number of columns, so as the prototype's
 * nearest column does they are centred half a pixel left of the odd record's middle: the hole of the label ring
 * at 70 % and 35 % is centred on 19.0 of the label's 39 pixels, not on its own middle, 19.5.
 */
export const labelShift = (width: 100 | SquashStep): number => (width === 100 ? 0 : -0.5);
