import { CLEAR } from "../../../../scripts/art/draw.mjs";
import { SQUASH_WIDTHS } from "../../../../scripts/art/sheets/flip.mjs";
import { drawRing, drawSquashed, holeMask } from "../../../../scripts/art/sheets/label-ring.mjs";
import { DISC_SIZES, labelSize } from "../motion/recordSizes";
import { layers } from "./layout";

const unit = (value: number, of: number) => Number((value / of).toFixed(6));

/** A canvas of the generator: a square of tones (CLEAR where nothing is drawn). */
interface Ring {
  width: number;
  height: number;
  px: Uint8Array;
}

type Run = { first: number; last: number } | null;

/**
 * The runs of the inside of a ring: one run per art pixel row (first and last column, or none for a row with no
 * inside). The inside is the clear pixels 4-connected to the ring's middle (an even ring has no middle pixel: the
 * row and column just before its middle line), with opaque pixels as walls. The ring has no cap any more (R3-2), so
 * the middle is clear. The clear pixels past the ring (the corners) are not in it, and neither are the single clear
 * pixels the ring's diagonals could leave between its outline and its lit line: the generator inks them (`fillGaps`),
 * so the inside is exactly what the ring encloses and no label pixel is drawn past it (G3 round 2, R2-1).
 */
function interiorRows(ring: Ring): Run[] {
  const side = ring.width;
  const clear = (x: number, y: number) => ring.px[y * side + x] === CLEAR;
  const hole = new Uint8Array(side * side);
  const mid = Math.floor((side - 1) / 2);
  const stack: [number, number][] = [[mid, mid]];
  while (stack.length > 0) {
    const [x, y] = stack.pop() as [number, number];
    if (x < 0 || y < 0 || x >= side || y >= side) continue;
    if (hole[y * side + x] === 1 || !clear(x, y)) continue;
    hole[y * side + x] = 1;
    stack.push([x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]);
  }
  return runsOf(side, (x, y) => hole[y * side + x] === 1);
}

/** The runs of the pixels of a square `side` across for which `has` is true, one per row (a convex shape has one run a row). */
function runsOf(side: number, has: (x: number, y: number) => boolean): Run[] {
  return Array.from({ length: side }, (_, y) => {
    const columns = Array.from({ length: side }, (_, x) => x).filter((x) => has(x, y));
    const [first, last] = [columns[0], columns[columns.length - 1]];
    return first === undefined || last === undefined ? null : { first, last };
  });
}

/**
 * The clip of a ring as one rectangle per art pixel row of its inside (in fractions of its own box, `width` across),
 * then one more per row of the spindle's hole. The path is drawn with the even-odd rule, so the hole's rectangles lie
 * in the interior's runs and cut them: the label shows through the ring and never in the hole, where the spindle
 * under the record does (R3-2). Every rectangle is on the art pixel grid.
 */
function pathOf(ring: Ring, hole: Uint8Array): string {
  const width = ring.width;
  let path = "";
  const add = (rows: Run[]) =>
    rows.forEach((row, y) => {
      if (row === null) return;
      const [left, right] = [unit(row.first, width), unit(row.last + 1, width)];
      const [top, bottom] = [unit(y, width), unit(y + 1, width)];
      path += `M${left} ${top}H${right}V${bottom}H${left}Z`;
    });
  add(interiorRows(ring));
  add(runsOf(width, (x, y) => hole[y * width + x] === 1));
  return path;
}

/**
 * The clip of one frame of the `label-ring` sheet: the ring as it is (0), or squashed to 70 % and 35 % (1 and 2,
 * R2-D8), drawn by the generator's own recipe at the label's size with the hole of the spindle's silhouette (the disc,
 * or the squashed ellipse of 4 and 2 columns). There is none for the edge: the label is hidden. Built from `drawRing`
 * and `drawSquashed`, not from the whole sheet, so nothing is drawn at module load that is not a path.
 */
export function labelClipPath(frame = 0): string {
  const size = layers.label.w;
  if (frame === 0) return pathOf(drawRing(size), holeMask(size));
  const body = SQUASH_WIDTHS[frame - 1]?.columns;
  if (body === undefined) throw new RangeError(`no label ring is drawn at frame ${frame}`);
  return pathOf(drawSquashed(size, body), holeMask(size, body));
}

/**
 * The clip of the label of a disc in flight (R2-D2, R2-D3) in fractions of the ring's own box, which is
 * `labelSize(size)` square: the ring is `drawRing` at that size, as the `record-size` sheet draws it, and the hole the
 * spindle's silhouette at that size (`holeSize`: 4, 3, 4 or 5). The ring inks the single pixels its diagonal steps leave
 * between its outline and its lit line, so the inside is exactly the 4-connected interior and no label pixel is drawn
 * past the ring at any size (R2-1). Only the twelve flight sizes have a ring: the record's own clip is `labelClipPath()`.
 */
export function sizeClipPath(size: number): string {
  if (!(DISC_SIZES as readonly number[]).includes(size)) {
    throw new RangeError(`no label ring is drawn for a disc of ${size}: use one of ${DISC_SIZES.join(", ")}`);
  }
  const n = labelSize(size);
  return pathOf(drawRing(n), holeMask(n));
}

/** The clip of every flight size, in the order of `DISC_SIZES`. */
export const sizeClipPaths: readonly string[] = DISC_SIZES.map((size) => sizeClipPath(size));

/** The ids of the `<clipPath>` of each flight size, in the order of `DISC_SIZES`, beside the flip's own. */
export const SIZE_CLIP_IDS: readonly string[] = DISC_SIZES.map((size) => `elepe-label-clip-size-${size}`);

/** The clip of every frame of the sheet, in frame order: the ring as it is, then at 70 % and 35 %. */
export const labelClipPaths: readonly string[] = Array.from({ length: 1 + SQUASH_WIDTHS.length }, (_, frame) =>
  labelClipPath(frame),
);

/**
 * The ids of the `<clipPath>` of each frame, in frame order: the clip of the ring as it is keeps its
 * own id, then the ones of the ring squashed to 70 % and 35 % (R2-D8). The label layer takes the one
 * of the ring frame that is drawn over it.
 */
export const LABEL_CLIP_IDS: readonly string[] = ["elepe-label-clip", "elepe-label-clip-70", "elepe-label-clip-35"];
