// Record sheet: the vinyl disc, static and minimal. A plain dark disc with a
// lit rim on the upper left, a subtle dithered sheen in two opposite wedges,
// and a transparent hole where the centre label shows. There is no groove
// texture: the only rings on a record are the track-gap rings of the `rings`
// sheet, drawn per side at runtime. Positions and sizes come from the
// `record` and `label` layers.
import {
  CLEAR,
  INK,
  SAGE,
  SHADE,
  bevel,
  createCanvas,
  createMask,
  ditherMask,
  discMask,
  dropOrphans,
  fillMask,
  toImage,
} from "../draw.mjs";

/** The sheen lies between these radii, in two wedges around this axis and its opposite. */
const SHEEN_INNER = 24;
const SHEEN_OUTER = 56;
/** Direction of the first wedge in degrees (y points down, so this is the upper right). */
const SHEEN_AXIS = -40;
const SHEEN_HALF_ANGLE = 15;
/** Bayer level 8 is a plain checkerboard: no pixel of it is ever alone. */
const SHEEN_LEVEL = 8;

/** The smallest angle in degrees between two directions. */
const turnBetween = (a, b) => Math.abs(((a - b + 540) % 360) - 180);

/** The two opposite wedges of the sheen, as a mask. */
function sheenMask(canvas, mid) {
  const mask = createMask(canvas);
  for (let y = 0; y < canvas.height; y++) {
    for (let x = 0; x < canvas.width; x++) {
      const [dx, dy] = [x - mid, y - mid];
      const radius = Math.hypot(dx, dy);
      if (radius < SHEEN_INNER || radius > SHEEN_OUTER) continue;
      const angle = (Math.atan2(dy, dx) * 180) / Math.PI;
      const turn = Math.min(turnBetween(angle, SHEEN_AXIS), turnBetween(angle, SHEEN_AXIS + 180));
      if (turn <= SHEEN_HALF_ANGLE) mask[y * canvas.width + x] = 1;
    }
  }
  return mask;
}

export function draw({ layers }) {
  const { w } = layers.record;
  const c = createCanvas(w, w);
  const mid = (w - 1) / 2;
  const disc = (r) => discMask(c, mid, mid, r);

  fillMask(c, disc(mid), INK);
  bevel(c, disc(mid), { light: SAGE, dark: SHADE, mid: SHADE, centre: [mid, mid] });

  ditherMask(c, sheenMask(c, mid), { dark: INK, light: SHADE, level: SHEEN_LEVEL });
  dropOrphans(c, SHADE, INK);

  fillMask(c, disc((layers.label.w - 1) / 2), CLEAR);
  return c;
}

export default {
  name: "record",
  count: 1,
  frame: ({ layers }) => ({ w: layers.record.w, h: layers.record.h }),
  anchor: ({ layers }) => ({ x: (layers.record.w - 1) / 2, y: (layers.record.h - 1) / 2 }),
  draw,
  generate: (layout, palette) => toImage(draw(layout), palette),
};
