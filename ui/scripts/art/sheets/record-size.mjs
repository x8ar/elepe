// Record-size sheet: the record as it is drawn in flight when R2-D2 puts a record on the turntable, R2-D3 takes
// it off and a change of disc swaps one for another (G3 round 2). The record leaves the sleeve at the sleeve's
// size and grows to its own through five sizes in between, so the scene needs a disc and a label ring at each
// size that stay on the art grid: scaling the 125 px `record` sprite on screen would leave it.
//
// Twelve frames of 125 x 125, each anchored on the record's middle like `flip`:
//   - 0 to 5, the discs of `DISC_SIZES`: the `record` recipe at that diameter (`drawDisc` of `record.mjs`), so
//     the rim is one lit pixel circle, the two sheen wedges keep their angles with their radii scaled by size /
//     125, and the hole for the label is `labelSize(size)` across. A disc is DRAWN, never the sprite resampled:
//     the prototype resized `record.png` by the nearest pixel, which drops and doubles whole steps of the rim and
//     thins the sheen to a scatter;
//   - 6 to 11, the label rings of the same sizes: the `label-ring` recipe (`drawRing` of `label-ring.mjs`) at
//     `labelSize(size)`, closed, with a clear hole for the label and the spindle cap in its proportion.
// The 125 disc is the `record` sprite and its ring is frame 0 of `label-ring`, so neither is in this sheet. The
// label itself is never in it: it is a vector the scene draws and clips by the ring's hole.
//
// The ring's diagonal stair steps leave single clear pixels between its outline and its lit ring, which no side of
// the interior reaches. On the 39 px ring they stay out of the label's clip and read as ink on the platter (5.68n),
// so the flight rings paint them `ink` (`fillGaps`): the clip of a ring is then exactly its 4-connected interior,
// and the ring and its clip are exactly the disc's hole.
//
// Even sizes sit on the middle of two columns and two rows (61.5 in the cell), half a pixel left of and above the
// cell's own middle, as the approved squashed bodies of `flip` do.
import { CLEAR, INK, toImage } from "../draw.mjs";
import { drawRing } from "./label-ring.mjs";
import { strip } from "./parts.mjs";
import { drawDisc } from "./record.mjs";

/**
 * The sizes a record is drawn at between the sleeve and the platter: 82 is the sleeve's size (the bay's 90 less
 * the 4 px inset on each side, which the UI's `bayCover` is), and 85, 93, 104, 114 and 122 are the prototype's
 * 82 + 43 x smoothstep(i / 6), rounded, for i = 1 to 5. The sixth step is the record itself, 125.
 */
export const DISC_SIZES = [82, 85, 93, 104, 114, 122];

/** Where each group of frames starts: the six discs, then the six rings. */
export const RECORD_SIZE_FRAMES = { disc: 0, ring: DISC_SIZES.length };

/** The size of the record and of its label, which the proportion of every other size is taken from. */
const RECORD = 125;
const LABEL = 39;

/**
 * The size of the label's hole on a disc of `size`: 39 x size / 125 made the parity of the size, so that the hole
 * and the disc share one middle (26, 27, 29, 32, 36 and 38 for the six sizes; 39 for 125).
 */
export function labelSize(size) {
  const parity = size % 2;
  return 2 * Math.round(((LABEL * size) / RECORD - parity) / 2) + parity;
}

/** The pixels 4-connected to (x, y) that are `value`, as a set of "x,y" keys. */
function flood(canvas, x, y, value) {
  const seen = new Set();
  const stack = [[x, y]];
  while (stack.length > 0) {
    const [px, py] = stack.pop();
    const where = `${px},${py}`;
    if (px < 0 || py < 0 || px >= canvas.width || py >= canvas.height || seen.has(where)) continue;
    if (canvas.px[py * canvas.width + px] !== value) continue;
    seen.add(where);
    stack.push([px + 1, py], [px - 1, py], [px, py + 1], [px, py - 1]);
  }
  return seen;
}

/**
 * Paints `ink` on every clear pixel a ring encloses that its interior does not reach by a side: the single pixels
 * its diagonal steps leave between the outline and the lit ring. The interior is what a flood from beside the spindle
 * (the first clear pixel right of the middle) reaches, and the outside what a flood from the four corners reaches.
 * Returns how many pixels it painted.
 */
export function fillGaps(ring) {
  const row = Math.floor((ring.height - 1) / 2);
  let x = Math.floor((ring.width - 1) / 2);
  while (ring.px[row * ring.width + x] !== CLEAR) x++;
  const interior = flood(ring, x, row, CLEAR);
  // the ring touches the edge of its own square on four sides, which cuts the outside into four corners
  const { width: w, height: h } = ring;
  const outside = new Set([[0, 0], [w - 1, 0], [0, h - 1], [w - 1, h - 1]].flatMap(([cx, cy]) => [...flood(ring, cx, cy, CLEAR)]));
  let filled = 0;
  ring.px.forEach((value, i) => {
    if (value === CLEAR && !interior.has(`${i % ring.width},${Math.floor(i / ring.width)}`) && !outside.has(`${i % ring.width},${Math.floor(i / ring.width)}`)) {
      ring.px[i] = INK;
      filled++;
    }
  });
  return filled;
}

/**
 * Paints a ring on the middle of a frame. A ring and the disc it belongs to have the parity of the same size, so
 * both land on the same middle: floor((125 - n) / 2) is the first column of an n wide shape of either parity.
 */
function placeRing(frame, ring) {
  const at = Math.floor((frame.width - ring.width) / 2);
  ring.px.forEach((value, i) => {
    if (value !== CLEAR) frame.px[(at + Math.floor(i / ring.width)) * frame.width + at + (i % ring.width)] = value;
  });
}

/** The ring of the label of a disc of `size`, as the scene draws it in flight: the recipe's ring with its diagonal gaps inked. */
function flightRing(size) {
  const ring = drawRing(labelSize(size));
  fillGaps(ring);
  return ring;
}

export function draw({ layers }) {
  const { w, h } = layers.record;
  return strip(w, h, 2 * DISC_SIZES.length, (frame, index) => {
    const size = DISC_SIZES[index % DISC_SIZES.length];
    if (index < RECORD_SIZE_FRAMES.ring) frame.px.set(drawDisc(w, size, labelSize(size)).px);
    else placeRing(frame, flightRing(size));
  });
}

export default {
  name: "record-size",
  count: 2 * DISC_SIZES.length,
  frame: ({ layers }) => ({ w: layers.record.w, h: layers.record.h }),
  anchor: ({ layers }) => ({ x: (layers.record.w - 1) / 2, y: (layers.record.h - 1) / 2 }),
  draw,
  generate: (layout, palette) => toImage(draw(layout), palette),
};
