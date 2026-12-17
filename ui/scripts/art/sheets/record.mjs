// Record sheet: the vinyl disc, static and minimal. A plain dark disc with a
// lit rim on the upper left, a subtle dithered sheen in two opposite wedges,
// and a transparent hole where the centre label shows. There is no groove
// texture: the only rings on a record are the track-gap rings of the `rings`
// sheet, drawn per side at runtime. Positions and sizes come from the
// `record` and `label` layers.
//
// The recipe is a function of the disc's diameter (`drawDisc`), so the
// `record-size` sheet draws the discs of a record in flight with the same
// rim, sheen and hole instead of resizing this sprite: the sheen's radii
// scale with the diameter and the hole is the label's size at that diameter.
import {
  CLEAR,
  INK,
  SAGE,
  SHADE,
  bevel,
  createCanvas,
  createMask,
  ditherMask,
  dropOrphans,
  fillMask,
  roundMask,
  toImage,
} from "../draw.mjs";

/** The diameter the sheen's radii are given for: the record itself. */
const RECORD_DIAMETER = 125;
/** The sheen lies between these radii on the record, in two wedges around this axis and its opposite. */
const SHEEN_INNER = 24;
const SHEEN_OUTER = 56;
/** Direction of the first wedge in degrees (y points down, so this is the upper right). */
const SHEEN_AXIS = -40;
const SHEEN_HALF_ANGLE = 15;
/** Bayer level 8 is a plain checkerboard: no pixel of it is ever alone. */
const SHEEN_LEVEL = 8;

/** The smallest angle in degrees between two directions. */
const turnBetween = (a, b) => Math.abs(((a - b + 540) % 360) - 180);

/** The two opposite wedges of the sheen, as a mask; the radii scale by `scale`. */
function sheenMask(canvas, mid, scale) {
  const mask = createMask(canvas);
  for (let y = 0; y < canvas.height; y++) {
    for (let x = 0; x < canvas.width; x++) {
      const [dx, dy] = [x - mid, y - mid];
      const radius = Math.hypot(dx, dy);
      if (radius < SHEEN_INNER * scale || radius > SHEEN_OUTER * scale) continue;
      const angle = (Math.atan2(dy, dx) * 180) / Math.PI;
      const turn = Math.min(turnBetween(angle, SHEEN_AXIS), turnBetween(angle, SHEEN_AXIS + 180));
      if (turn <= SHEEN_HALF_ANGLE) mask[y * canvas.width + x] = 1;
    }
  }
  return mask;
}

/**
 * The disc of `size` pixels across in a `cell` by `cell` canvas, with a clear hole `hole` across for the label.
 * It is centred in the cell: an odd size on a pixel, an even size on the middle of two columns and two rows,
 * half a pixel left of the cell's middle, as the squashed bodies of the `flip` sheet are.
 */
export function drawDisc(cell, size, hole) {
  const c = createCanvas(cell, cell);
  const mid = Math.floor((cell - size) / 2) + (size - 1) / 2;
  const disc = (diameter) => roundMask(c, mid, mid, diameter);

  fillMask(c, disc(size), INK);
  bevel(c, disc(size), { light: SAGE, dark: SHADE, mid: SHADE, centre: [mid, mid] });

  ditherMask(c, sheenMask(c, mid, size / RECORD_DIAMETER), { dark: INK, light: SHADE, level: SHEEN_LEVEL });
  dropOrphans(c, SHADE, INK);

  fillMask(c, disc(hole), CLEAR);
  return c;
}

export function draw({ layers }) {
  return drawDisc(layers.record.w, layers.record.w, layers.label.w);
}

export default {
  name: "record",
  count: 1,
  frame: ({ layers }) => ({ w: layers.record.w, h: layers.record.h }),
  anchor: ({ layers }) => ({ x: (layers.record.w - 1) / 2, y: (layers.record.h - 1) / 2 }),
  draw,
  generate: (layout, palette) => toImage(draw(layout), palette),
};
