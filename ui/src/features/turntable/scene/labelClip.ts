import { CLEAR } from "../../../../scripts/art/draw.mjs";
import labelRing from "../../../../scripts/art/sheets/label-ring.mjs";
import recordSize from "../../../../scripts/art/sheets/record-size.mjs";
import layout from "../../../../../design/art/layout.json";
import { DISC_SIZES, cellOffset, labelSize, ringSizeFrame } from "../motion/recordSizes";

const unit = (value: number, of: number) => Number((value / of).toFixed(6));

/**
 * The clear pixels of one frame of the `label-ring` sheet (0 the ring as it is, 1 and 2 the ring
 * squashed to 70 % and 35 %) that the ring encloses, one run per art pixel row (first and last
 * column, or none for a row with no hole). The sheet is drawn by the same generator that builds
 * the sprite, so the clip follows the art. The hole is the clear region the label sits in: the
 * clear pixels 4-connected to the first one beside the spindle, with opaque pixels as walls. The
 * clear pixels past the ring are not in it (the corners), and neither are the single clear pixels
 * that the ring's diagonals leave between its outline and its lit line (five per corner on the
 * full ring): each is walled in on all four sides, so a clip that only left out the corners
 * showed the label through them, outside the ring (G3 round 2, R2-1). The vinyl shows there.
 */
function holeRows(frame: number): ({ first: number; last: number } | null)[] {
  const canvas = labelRing.draw(layout);
  // The frames are square cells side by side: the cell is as wide as the sheet is tall.
  const [side, origin] = [canvas.height, frame * canvas.height];
  return holeRowsOf(side, (x, y) => canvas.px[y * canvas.width + origin + x] === CLEAR);
}

/**
 * The runs of the hole of a ring `side` pixels across, given whether a pixel of it is clear: the clear pixels
 * 4-connected to the first clear one right of the middle (an even ring has no middle pixel: the row and column
 * just before its middle line), with opaque pixels as walls.
 */
function holeRowsOf(side: number, clear: (x: number, y: number) => boolean): ({ first: number; last: number } | null)[] {
  const hole = new Uint8Array(side * side);
  const mid = Math.floor((side - 1) / 2);
  let start = mid;
  while (start < side && !clear(start, mid)) start++;
  const stack: [number, number][] = [[start, mid]];
  while (stack.length > 0) {
    const [x, y] = stack.pop() as [number, number];
    if (x < 0 || y < 0 || x >= side || y >= side) continue;
    if (hole[y * side + x] === 1 || !clear(x, y)) continue;
    hole[y * side + x] = 1;
    stack.push([x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]);
  }
  return Array.from({ length: side }, (_, y) => {
    const columns = Array.from({ length: side }, (_, x) => x).filter((x) => hole[y * side + x] === 1);
    const [first, last] = [columns[0], columns[columns.length - 1]];
    return first === undefined || last === undefined ? null : { first, last };
  });
}

/** One rectangle per art pixel row of a hole, in fractions of its ring's box (`rows.length` across). */
function pathOf(rows: ({ first: number; last: number } | null)[]): string {
  const width = rows.length;
  let path = "";
  rows.forEach((row, y) => {
    if (row === null) return;
    const [left, right] = [unit(row.first, width), unit(row.last + 1, width)];
    const [top, bottom] = [unit(y, width), unit(y + 1, width)];
    path += `M${left} ${top}H${right}V${bottom}H${left}Z`;
  });
  return path;
}

/**
 * The inside of the centre label ring of a frame as one rectangle per art pixel row (in
 * fractions of the label box), so the vector label is clipped on the art pixel grid: no label
 * pixel is ever drawn past the ring, whatever its angle, and no edge pixel is half covered
 * (G3 P1, a label has only its own colours). The ring is opaque, so it covers the pixels of a
 * run that are its own. Frame 0 is the clip of the ring as it is; frames 1 and 2 follow the
 * squashed rings of a side change (R2-D8), and there is none for the edge: the label is hidden.
 */
export function labelClipPath(frame = 0): string {
  return pathOf(holeRows(frame));
}

/**
 * The inside of the label ring of a disc in flight (R2-D2, R2-D3) as one rectangle per art pixel row, in
 * fractions of the ring's own box, which is `labelSize(size)` square: the ring is frame `ringSizeFrame(size)` of
 * the `record-size` sheet, drawn by the same generator that builds the sprite, so the clip follows the art. The
 * sheet inks the single pixels the ring's diagonal steps leave between its outline and its lit line, so the hole
 * is exactly the 4-connected interior and no label pixel is drawn past the ring at any size (R2-1). Only the
 * six flight sizes have a ring: the record's own clip is `labelClipPath()`.
 */
export function sizeClipPath(size: number): string {
  const frame = ringSizeFrame(size);
  if (frame === null) throw new RangeError(`no label ring is drawn for a disc of ${size}: use one of ${DISC_SIZES.join(", ")}`);
  const canvas = recordSize.draw(layout);
  // The ring sits on the middle of its cell, as the disc it belongs to does: the box starts `cellOffset` in.
  const [n, cell] = [labelSize(size), canvas.height];
  const [at, origin] = [cellOffset(n), frame * cell];
  return pathOf(holeRowsOf(n, (x, y) => canvas.px[(at + y) * canvas.width + origin + at + x] === CLEAR));
}

/** The clip of every flight size, in the order of `DISC_SIZES`. */
export const sizeClipPaths: readonly string[] = DISC_SIZES.map((size) => sizeClipPath(size));

/** The ids of the `<clipPath>` of each flight size, in the order of `DISC_SIZES`, beside the flip's own. */
export const SIZE_CLIP_IDS: readonly string[] = DISC_SIZES.map((size) => `elepe-label-clip-size-${size}`);

/** The clip of every frame of the sheet, in frame order: the ring as it is, then at 70 % and 35 %. */
export const labelClipPaths: readonly string[] = Array.from({ length: labelRing.count }, (_, frame) =>
  labelClipPath(frame),
);

/**
 * The ids of the `<clipPath>` of each frame, in frame order: the clip of the ring as it is keeps its
 * own id, then the ones of the ring squashed to 70 % and 35 % (R2-D8). The label layer takes the one
 * of the ring frame that is drawn over it.
 */
export const LABEL_CLIP_IDS: readonly string[] = ["elepe-label-clip", "elepe-label-clip-70", "elepe-label-clip-35"];
