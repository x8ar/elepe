// Spindle sheet: the spindle of the platter, one frame (G3 round 3, R3-2). It was the cap in the middle of every ring
// of `label-ring` and `record-size`, so it turned, squashed and flew with the record. It is a fixed part of the
// platter now: the scene draws it as its own layer under the record and never moves it, and the see-through hole of
// every record (cut in the label's clip) shows it, with the same pixels as the cap had.
//
// The frame is today's cap, pixel for pixel: the spindle of the 39 px label (`spindleDiameter(39)` = 5), drawn by the
// recipe the ring drew it with (`raise`: an `ink` outline, a `sage` face and a bevel just inside the outline, lit by
// the direction of each pixel from the middle), in four tones and clear, with the four corners clear.
import { MIST, SAGE, SHADE, createCanvas, raise, roundMask, toImage } from "../draw.mjs";
import { spindleDiameter } from "./label-ring.mjs";

/** The spindle `size` across, on the middle of its own square: the cap that a ring of that label size drew. */
function drawSpindle(size) {
  const c = createCanvas(size, size);
  const mid = (size - 1) / 2;
  raise(c, roundMask(c, mid, mid, size), { fill: SAGE, light: MIST, dark: SHADE, centre: [mid, mid] });
  return c;
}

/** The spindle's diameter: the cap of the record's own label. */
const diameterOf = ({ layers }) => spindleDiameter(layers.label.w);

export function draw(layout) {
  return drawSpindle(diameterOf(layout));
}

export default {
  name: "spindle",
  count: 1,
  frame: (layout) => ({ w: diameterOf(layout), h: diameterOf(layout) }),
  anchor: (layout) => ({ x: (diameterOf(layout) - 1) / 2, y: (diameterOf(layout) - 1) / 2 }),
  draw,
  generate: (layout, palette) => toImage(draw(layout), palette),
};
