// Label-ring sheet: the hard ring and the spindle that sit over the edge of
// the centre label. The label itself is drawn at runtime from the cover, so
// its edge would be ragged; this ring owns that edge. Everything inside the
// ring is clear so the label shows, and so are the corners.
//
// Three frames (R2-D8, the same-disc side change): the ring as it is, and the
// same ring squashed to 70 % and 35 % of the label's width while the record
// turns over, each as tall as the label. There is no frame for the edge: the
// label and its ring are hidden there. A squashed ring is drawn, not
// resampled: squashing the finished ring by the nearest column (as the
// prototype did with a screenshot) drops the columns its steep sides stand on
// and breaks its outline. It is drawn with the same recipe (an outline in
// ink, a lit ring just inside it, a spindle cap), with an ellipse in place of
// the circle, and lit by the angle each pixel had before the squash so the
// light stays on the left.
//
// The ring is as wide as the record's label hole at that squash, an even
// number of columns (28 and 14), so it sits on the middle of columns 18 and
// 19, half a pixel left of the cell's middle, as the squashed bodies of the
// `flip` sheet and the rings of `rings-squash` sit on 61.5 of the record.
//
// The ring as it is is a function of the label's size (`drawRing`): the
// `record-size` sheet draws it at the label of each disc a record in flight
// is drawn at, with the same outline, lit ring and cap, and the cap in the
// label's proportion.
import {
  INK,
  MIST,
  SAGE,
  SHADE,
  bevel,
  createCanvas,
  createMask,
  erode,
  raise,
  roundMask,
  strokeMask,
  toImage,
} from "../draw.mjs";
import { SQUASH_WIDTHS } from "./flip.mjs";
import { strip } from "./parts.mjs";
import { ringColumns } from "./rings-squash.mjs";

/** Radius of the spindle cap on the 39 px label. */
const SPINDLE = 2;
/** The label the ring was drawn for: the record's own. */
const FULL_SIZE = 39;

/**
 * The diameter of the spindle cap on a ring `size` across: the cap's share of the 39 px label, rounded to the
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

/**
 * The ring as it is on a label `size` across: an outline on the very edge of the label, a lit ring just inside
 * it and a spindle cap. An odd size is centred on a pixel; an even one on the middle of two columns and rows.
 */
export function drawRing(size) {
  const c = createCanvas(size, size);
  const mid = (size - 1) / 2;
  strokeMask(c, roundMask(c, mid, mid, size), INK);
  bevel(c, roundMask(c, mid, mid, size - 2), { light: MIST, dark: SHADE, mid: SAGE, centre: [mid, mid] });
  raise(c, roundMask(c, mid, mid, spindleDiameter(size)), {
    fill: SAGE,
    light: MIST,
    dark: SHADE,
    centre: [mid, mid],
  });
  return c;
}

/**
 * The ring squashed to the record body of `body` columns, by the same recipe with an ellipse of the squashed
 * width in place of each circle, and its spindle cap squashed the same way.
 */
function drawSquashed(size, body) {
  const c = createCanvas(size, size);
  const mid = (size - 1) / 2;
  const columns = ringColumns(mid, body);
  const cap = ringColumns(SPINDLE, body);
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
  drawCap(c, cap, centre);
  return c;
}

/**
 * The spindle cap squashed to `columns`: `raise` with an ellipse in place of the circle. Two columns have no
 * room for an outline beside a lit face, so such a cap keeps its outline on its top and bottom rows only and
 * its two columns are the lit and the shaded face, as the prototype's nearest column of the cap has them.
 */
function drawCap(c, columns, centre) {
  const mask = ellipse(c, columns, Math.floor((c.width - columns) / 2), SPINDLE);
  const options = { light: MIST, dark: SHADE, centre, squash: columns / (2 * SPINDLE + 1) };
  if (columns > 2) return raise(c, mask, { fill: SAGE, ...options });
  bevel(c, mask, { ...options, mid: SAGE });
  const open = (x, y) => y < 0 || y >= c.height || mask[y * c.width + x] === 0;
  mask.forEach((value, i) => {
    const [x, y] = [i % c.width, Math.floor(i / c.width)];
    if (value === 1 && (open(x, y - 1) || open(x, y + 1))) c.px[i] = INK;
  });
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
