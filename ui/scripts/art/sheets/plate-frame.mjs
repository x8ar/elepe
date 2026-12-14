// Plate-frame sheet: the glass over the speed plate's counter, drawn above the
// live text's lines. Only the two hard glints (top left and bottom right) are
// opaque, on the same pixels as the glints of the chassis, and both stay clear
// of the text rows (glass rows 4 to 8), so the counter under the glass is never
// covered. The frame is as large as the `speedPlate` layer. It is the display's
// `display-frame` at the plate's smaller scale: glints of 3 steps, not 4.
import { createCanvas, toImage } from "../draw.mjs";
import { glint } from "./parts.mjs";

/** The plate's glints are triangles of 3 steps. */
const PLATE_GLINT = 3;

const frame = ({ layers }) => ({ w: layers.speedPlate.w, h: layers.speedPlate.h });

export function draw(layout) {
  const { w, h } = frame(layout);
  const c = createCanvas(w, h);
  glint(c, 2, 2, 1, 1, PLATE_GLINT);
  glint(c, w - 3, h - 3, -1, -1, PLATE_GLINT);
  return c;
}

export default {
  name: "plate-frame",
  count: 1,
  frame,
  anchor: () => ({ x: 0, y: 0 }),
  draw,
  generate: (layout, palette) => toImage(draw(layout), palette),
};
