// Flip sheet: the record turned over, in six frames. Seen from above, a disc
// that turns about its horizontal axis narrows to a sliver and widens again,
// so each frame is an ellipse as tall as the record. The first three frames
// narrow with the rim lit on the left, as in the record sheet; the last three
// are their mirror images, the other face coming up with the light on the
// right. Positions and sizes come from the `record` layer.
import { INK, SAGE, SHADE, bevel, ellipseMask, fillMask, toImage } from "../draw.mjs";
import { strip } from "./parts.mjs";

/** How much of its width the record shows in each of the first three frames. */
const SCALES = [0.85, 0.55, 0.2];

/** Reverses every row of a canvas. */
function mirror({ width, height, px }) {
  for (let y = 0; y < height; y++) px.subarray(y * width, (y + 1) * width).reverse();
}

export function draw({ layers }) {
  const { w, h } = layers.record;
  const mid = (w - 1) / 2;
  return strip(w, h, 2 * SCALES.length, (c, index) => {
    const turning = index < SCALES.length ? index : 2 * SCALES.length - 1 - index;
    const shape = ellipseMask(c, mid, mid, Math.round(mid * SCALES[turning]), mid);
    fillMask(c, shape, INK);
    bevel(c, shape, { light: SAGE, dark: SHADE, mid: SHADE, centre: [mid, mid] });
    if (index >= SCALES.length) mirror(c);
  });
}

export default {
  name: "flip",
  count: 2 * SCALES.length,
  frame: ({ layers }) => ({ w: layers.record.w, h: layers.record.h }),
  anchor: ({ layers }) => ({ x: (layers.record.w - 1) / 2, y: (layers.record.h - 1) / 2 }),
  draw,
  generate: (layout, palette) => toImage(draw(layout), palette),
};
