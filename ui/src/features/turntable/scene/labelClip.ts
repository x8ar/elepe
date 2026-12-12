import { CLEAR } from "../../../../scripts/art/draw.mjs";
import labelRing from "../../../../scripts/art/sheets/label-ring.mjs";
import layout from "../../../../../design/art/layout.json";

const unit = (value: number, of: number) => Number((value / of).toFixed(6));

/**
 * The clear pixels of the `label-ring` sheet that the ring encloses, one run
 * per art pixel row (first and last column, or none for a row with no hole).
 * The sheet is drawn by the same generator that builds the sprite, so the clip
 * follows the art. The hole is the clear region the label sits in: the clear
 * pixels 4-connected to the first one beside the spindle, with opaque pixels
 * as walls. The clear pixels past the ring are not in it (the corners), and
 * neither are the single clear pixels that the ring's diagonals leave between
 * its outline and its lit line (five per corner): each is walled in on all
 * four sides, so a clip that only left out the corners showed the label
 * through them, outside the ring (G3 round 2, R2-1). The vinyl shows there.
 */
function holeRows(): ({ first: number; last: number } | null)[] {
  const canvas = labelRing.draw(layout);
  const { width, height } = canvas;
  const hole = new Uint8Array(width * height);
  const mid = (width - 1) / 2;
  let start = mid;
  while (start < width && canvas.px[mid * width + start] !== CLEAR) start++;
  const stack: [number, number][] = [[start, mid]];
  while (stack.length > 0) {
    const [x, y] = stack.pop() as [number, number];
    if (x < 0 || y < 0 || x >= width || y >= height) continue;
    const at = y * width + x;
    if (hole[at] === 1 || canvas.px[at] !== CLEAR) continue;
    hole[at] = 1;
    stack.push([x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]);
  }
  return Array.from({ length: height }, (_, y) => {
    const columns = Array.from({ length: width }, (_, x) => x).filter((x) => hole[y * width + x] === 1);
    const [first, last] = [columns[0], columns[columns.length - 1]];
    return first === undefined || last === undefined ? null : { first, last };
  });
}

/**
 * The inside of the centre label ring as one rectangle per art pixel row (in
 * fractions of the label box), so the vector label is clipped on the art
 * pixel grid: no label pixel is ever drawn past the ring, whatever its angle,
 * and no edge pixel is half covered (G3 P1, a label has only its own colours).
 * The ring is opaque, so it covers the pixels of a run that are its own.
 */
export function labelClipPath(): string {
  const rows = holeRows();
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
