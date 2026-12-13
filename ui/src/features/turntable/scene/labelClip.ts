import { CLEAR } from "../../../../scripts/art/draw.mjs";
import labelRing from "../../../../scripts/art/sheets/label-ring.mjs";
import layout from "../../../../../design/art/layout.json";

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
  const { height } = canvas;
  // The frames are square cells side by side: the cell is as wide as the sheet is tall.
  const [width, origin] = [height, frame * height];
  const hole = new Uint8Array(width * height);
  const clear = (x: number, y: number) => canvas.px[y * canvas.width + origin + x] === CLEAR;
  const mid = (width - 1) / 2;
  let start = mid;
  while (start < width && !clear(start, mid)) start++;
  const stack: [number, number][] = [[start, mid]];
  while (stack.length > 0) {
    const [x, y] = stack.pop() as [number, number];
    if (x < 0 || y < 0 || x >= width || y >= height) continue;
    if (hole[y * width + x] === 1 || !clear(x, y)) continue;
    hole[y * width + x] = 1;
    stack.push([x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]);
  }
  return Array.from({ length: height }, (_, y) => {
    const columns = Array.from({ length: width }, (_, x) => x).filter((x) => hole[y * width + x] === 1);
    const [first, last] = [columns[0], columns[columns.length - 1]];
    return first === undefined || last === undefined ? null : { first, last };
  });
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
  const rows = holeRows(frame);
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
