import { layers, type Rect } from "../scene/layout";

/**
 * Where each frame of the `record-size` sheet is (R2-D2, R2-D3), as the generator lays it out: the six discs a
 * record is drawn at between the sleeve and the platter (frames 0 to 5), then the six rings of their labels
 * (frames 6 to 11). A test reads the generator's own table and the built sheet, so the two cannot drift, and the
 * app never imports the generator.
 *
 * The 125 px record is the `record` sprite and its ring is frame 0 of `label-ring`, so neither is in this sheet.
 */
export const DISC_SIZES = [82, 85, 93, 104, 114, 122] as const;
export type DiscSize = (typeof DISC_SIZES)[number];

/** The record at rest: the size the last grow step reaches, drawn by the `record` sprite. */
export const RECORD_SIZE = layers.record.w;

/** The record's label and the proportion of every other size's label (the 39 px hole of the 125 px record). */
const RECORD_LABEL = layers.label.w;

/**
 * The size of the label's hole, and so of its ring, on a disc of `size`: 39 x size / 125 made the parity of the
 * size so that the hole and the disc share one middle (26, 27, 29, 32, 36 and 38 for the six sizes, 39 for 125).
 */
export function labelSize(size: number): number {
  const parity = size % 2;
  return 2 * Math.round(((RECORD_LABEL * size) / RECORD_SIZE - parity) / 2) + parity;
}

const indexOf = (size: number): number => (DISC_SIZES as readonly number[]).indexOf(size);

/**
 * The frame of the `record-size` sheet that holds the disc of `size` (0 to 5), or null for a size that has none:
 * the record itself (125) is the `record` sprite, and no other size is ever drawn.
 */
export function discSizeFrame(size: number): number | null {
  const index = indexOf(size);
  return index < 0 ? null : index;
}

/** The frame that holds the ring of the label of a disc of `size` (6 to 11), or null for a size that has none. */
export function ringSizeFrame(size: number): number | null {
  const index = indexOf(size);
  return index < 0 ? null : DISC_SIZES.length + index;
}

/**
 * The first column and row, in the sheet's 125 px cell, of a shape `n` across: the cell's middle for an odd
 * `n`, and for an even one the line between two pixels, half a pixel left of and above the middle, as the
 * approved squashed bodies of `flip` sit. A disc and its ring have the parity of the same size, so they share it.
 */
export const cellOffset = (n: number): number => Math.floor((RECORD_SIZE - n) / 2);

/**
 * The box of a disc of `size` on its `centre` (a point in art pixels, where a path of smoothstep steps leaves it
 * between pixels), in whole art pixels: `size` square, as near the centre as a pixel grid allows (an edge on a
 * half pixel goes to the next pixel, right or down, as the prototype's plan reads it; a box edge is never a
 * fraction). It is where the disc's own opaque pixels land; the frame's 125 px cell then starts `cellOffset(size)`
 * before it.
 */
export function discBox(size: number, centre: { x: number; y: number }): Rect {
  return { x: Math.round(centre.x - size / 2), y: Math.round(centre.y - size / 2), w: size, h: size };
}
