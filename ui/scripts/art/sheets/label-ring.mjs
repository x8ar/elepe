// Label-ring sheet: the hard ring and the spindle that sit over the edge of
// the centre label. The label itself is drawn at runtime from the cover, so
// its edge would be ragged; this ring owns that edge. Everything inside the
// ring is clear so the label shows, and so are the corners.
import {
  INK,
  MIST,
  SAGE,
  SHADE,
  bevel,
  createCanvas,
  discMask,
  raise,
  strokeMask,
  toImage,
} from "../draw.mjs";

/** Radius of the spindle cap. */
const SPINDLE = 2;

export function draw({ layers }) {
  const { w } = layers.label;
  const c = createCanvas(w, w);
  const mid = (w - 1) / 2;
  // An outline on the very edge of the label and a lit ring just inside it.
  strokeMask(c, discMask(c, mid, mid, mid), INK);
  bevel(c, discMask(c, mid, mid, mid - 1), { light: MIST, dark: SHADE, mid: SAGE, centre: [mid, mid] });
  raise(c, discMask(c, mid, mid, SPINDLE), {
    fill: SAGE,
    light: MIST,
    dark: SHADE,
    centre: [mid, mid],
  });
  return c;
}

export default {
  name: "label-ring",
  count: 1,
  frame: ({ layers }) => ({ w: layers.label.w, h: layers.label.h }),
  anchor: ({ layers }) => ({ x: (layers.label.w - 1) / 2, y: (layers.label.h - 1) / 2 }),
  draw,
  generate: (layout, palette) => toImage(draw(layout), palette),
};
