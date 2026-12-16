// Label-ring sheet: the hard ring that sits over the edge of the centre
// label. The label itself is drawn at runtime from the cover, so its edge
// would be ragged; this ring owns that edge. Everything inside the ring is
// clear so the label shows, and so are the corners. There is no spindle cap in
// the middle (G3 round 3, R3-2): the spindle is a fixed part of the platter and
// has its own sheet (`spindle`), and the hole it shows through is cut in the
// label's clip, so a record turns, flips and flies without carrying it.
//
// Three frames (R2-D8, the same-disc side change): the ring as it is, and the
// same ring squashed to 70 % and 35 % of the label's width while the record
// turns over, each as tall as the label. There is no frame for the edge: the
// label and its ring are hidden there. A squashed ring is drawn, not
// resampled: squashing the finished ring by the nearest column (as the
// prototype did with a screenshot) drops the columns its steep sides stand on
// and breaks its outline. It is drawn with the same recipe (an outline in
// ink, a lit ring just inside it), with an ellipse in place of the circle, and
// lit by the angle each pixel had before the squash so the light stays on the
// left.
//
// The ring is as wide as the record's label hole at that squash, an even
// number of columns (28 and 14), so it sits on the middle of columns 18 and
// 19, half a pixel left of the cell's middle, as the squashed bodies of the
// `flip` sheet and the rings of `rings-squash` sit on 61.5 of the record.
//
// The ring as it is is a function of the label's size (`drawRing`): the
// `record-size` sheet draws it at the label of each disc a record in flight
// is drawn at, with the same outline and lit ring.
//
// The diagonal steps of the circle leave single clear pixels between the
// outline and the lit ring, which no side of the interior reaches. The full
// ring paints them `ink` at every size, frame 0 included (R3-2, decided
// 2026-12-16): on the seat the platter behind is ink, so nothing shows, but on
// the last ticks of a trip the record is off its seat over a dithered deck and
// the gaps would glint. The clip of a ring is then exactly its 4-connected
// interior. The squashed frames have no such gap.
import {
  CLEAR,
  INK,
  MIST,
  SAGE,
  SHADE,
  bevel,
  createCanvas,
  createMask,
  erode,
  roundMask,
  strokeMask,
  toImage,
} from "../draw.mjs";
import { SQUASH_WIDTHS } from "./flip.mjs";
import { strip } from "./parts.mjs";
import { ringColumns } from "./rings-squash.mjs";

/** Radius of the spindle on the 39 px label (the cap of the rings before round 3 and the layer of the `spindle` sheet). */
const SPINDLE = 2;
/** The label the ring was drawn for: the record's own. */
const FULL_SIZE = 39;

/**
 * The diameter of the spindle's hole on a ring `size` across: the spindle's share of the 39 px label, rounded to the
 * parity of the ring so that it shares the ring's middle (5 on 39, 3 or 4 on the smaller rings).
 */
export function spindleDiameter(size) {
  const parity = size % 2;
  return 2 * Math.round((((2 * SPINDLE + 1) * size) / FULL_SIZE - parity) / 2) + parity;
}

/**
 * The mask of the ellipse that is `columns` wide and `2 x radius + 1` tall, on the label's middle row and
 * from column `left`: the pixels whose centres lie inside it. `ellipseMask` of `draw.mjs` is centred on a pixel,
 * so its width is odd; a squashed ring sits on the middle of two columns and so has an even one.
 */
function ellipse(canvas, columns, left, radius) {
  const mask = createMask(canvas);
  const mid = (canvas.height - 1) / 2;
  const [a, b] = [columns / 2, radius + 0.5];
  for (let y = 0; y < canvas.height; y++) {
    for (let x = 0; x < canvas.width; x++) {
      if (((x + 0.5 - (left + a)) / a) ** 2 + ((y - mid) / b) ** 2 <= 1) mask[y * canvas.width + x] = 1;
    }
  }
  return mask;
}

/** The squash of each frame: none for the ring as it is, then the body columns of each `SQUASH_WIDTHS` step. */
const FRAMES = [null, ...SQUASH_WIDTHS.map(({ columns }) => columns)];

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
 * its diagonal steps leave between the outline and the lit ring. The interior is what a flood from the ring's middle
 * reaches, and the outside what a flood from the four corners reaches. Returns how many pixels it painted.
 */
export function fillGaps(ring) {
  const mid = Math.floor((ring.height - 1) / 2);
  const interior = flood(ring, Math.floor((ring.width - 1) / 2), mid, CLEAR);
  // the ring touches the edge of its own square on four sides, which cuts the outside into four corners
  const { width: w, height: h } = ring;
  const outside = new Set([[0, 0], [w - 1, 0], [0, h - 1], [w - 1, h - 1]].flatMap(([cx, cy]) => [...flood(ring, cx, cy, CLEAR)]));
  let filled = 0;
  ring.px.forEach((value, i) => {
    const where = `${i % w},${Math.floor(i / w)}`;
    if (value === CLEAR && !interior.has(where) && !outside.has(where)) {
      ring.px[i] = INK;
      filled++;
    }
  });
  return filled;
}

/**
 * The full ring on a label `size` across: an outline on the very edge of the label and a lit ring just inside
 * it, the diagonal gaps between them inked and the inside clear. An odd size is centred on a pixel; an even one on
 * the middle of two columns and rows.
 */
export function drawRing(size) {
  const c = createCanvas(size, size);
  const mid = (size - 1) / 2;
  strokeMask(c, roundMask(c, mid, mid, size), INK);
  bevel(c, roundMask(c, mid, mid, size - 2), { light: MIST, dark: SHADE, mid: SAGE, centre: [mid, mid] });
  fillGaps(c);
  return c;
}

/**
 * The ring squashed to the record body of `body` columns, by the same recipe with an ellipse of the squashed
 * width in place of the circle.
 */
export function drawSquashed(size, body) {
  const c = createCanvas(size, size);
  const mid = (size - 1) / 2;
  const columns = ringColumns(mid, body);
  const left = Math.floor((size - columns) / 2);
  const centre = [left + (columns - 1) / 2, mid];
  const outer = ellipse(c, columns, left, mid);
  strokeMask(c, outer, INK);
  bevel(c, erode(c, outer), {
    light: MIST,
    dark: SHADE,
    mid: SAGE,
    centre,
    squash: columns / size,
  });
  return c;
}

/**
 * The pixels of the spindle's silhouette in a ring `size` across, as a mask of the ring's own square (R3-2): the hole
 * the label's clip cuts, so the spindle shows through every record. For the ring as it is, the disc `spindleDiameter`
 * wide on the ring's middle. For the ring squashed to a record body of `body` columns, the ellipse of the squashed cap
 * (4 columns at 70 %, 2 at 35 %), five rows tall, on the same middle row.
 *
 * @param {number} size
 * @param {number | null} [body] the record body's columns at the squash (88 or 44), or null for the ring as it is
 */
export function holeMask(size, body = null) {
  const c = createCanvas(size, size);
  if (body === null) return roundMask(c, (size - 1) / 2, (size - 1) / 2, spindleDiameter(size));
  const columns = ringColumns(SPINDLE, body);
  return ellipse(c, columns, Math.floor((size - columns) / 2), SPINDLE);
}

export function draw({ layers }) {
  const { w, h } = layers.label;
  return strip(w, h, FRAMES.length, (frame, index) => frame.px.set((FRAMES[index] === null ? drawRing(w) : drawSquashed(w, FRAMES[index])).px));
}

export default {
  name: "label-ring",
  count: FRAMES.length,
  frame: ({ layers }) => ({ w: layers.label.w, h: layers.label.h }),
  anchor: ({ layers }) => ({ x: (layers.label.w - 1) / 2, y: (layers.label.h - 1) / 2 }),
  draw,
  generate: (layout, palette) => toImage(draw(layout), palette),
};
