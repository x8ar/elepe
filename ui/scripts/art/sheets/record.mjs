// First-pass record sheet: the vinyl disc, static. A lit rim on the upper
// left, groove rings every 3 pixels, ordered-dither bands for the shiny gaps
// between tracks, and a transparent hole where the album cover shows through.
// Positions and sizes come from the `record` and `label` layers.
import {
  CLEAR,
  INK,
  SAGE,
  SHADE,
  bevel,
  createCanvas,
  ditherMask,
  discMask,
  fillMask,
  strokeMask,
  subtract,
  toImage,
} from "../draw.mjs";

/** Radii of the groove rings: every 3 pixels, with two track gaps left out. */
const GROOVE_RINGS = [26, 29, 32, 35, 41, 44, 50, 53, 56];
/** Dithered gap bands, as [inner, outer] radii; the radius just outside each is plain INK. */
const TRACK_GAPS = [
  [37, 39],
  [46, 48],
];
/** A ring just outside the label hole. */
const LABEL_RING_GAP = 2;

export function draw({ layers }) {
  const { w } = layers.record;
  const c = createCanvas(w, w);
  const mid = (w - 1) / 2;
  const disc = (r) => discMask(c, mid, mid, r);

  fillMask(c, disc(mid), INK);
  bevel(c, disc(mid), { light: SAGE, dark: SHADE, mid: SHADE, centre: [mid, mid] });

  for (const [inner, outer] of TRACK_GAPS) {
    ditherMask(c, subtract(disc(outer), disc(inner - 1)), { dark: INK, light: SHADE, level: 8 });
  }
  for (const r of GROOVE_RINGS) strokeMask(c, disc(r), SHADE);

  const hole = (layers.label.w - 1) / 2;
  strokeMask(c, disc(hole + LABEL_RING_GAP), SHADE);
  fillMask(c, disc(hole), CLEAR);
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
