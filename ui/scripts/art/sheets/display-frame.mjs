// Display-frame sheet: the glass over the display, drawn above the live text.
// Only the two hard glints (top left and bottom right) are opaque, on the
// same pixels as the glints of the chassis, and both stay clear of the text
// areas, so the text under the glass is never covered. The frame is as large
// as the `display` layer.
import { createCanvas, toImage } from "../draw.mjs";
import { glint } from "./parts.mjs";

const frame = ({ layers }) => ({ w: layers.display.w, h: layers.display.h });

export function draw(layout) {
  const { w, h } = frame(layout);
  const c = createCanvas(w, h);
  glint(c, 2, 2, 1, 1);
  glint(c, w - 3, h - 3, -1, -1);
  return c;
}

export default {
  name: "display-frame",
  count: 1,
  frame,
  anchor: () => ({ x: 0, y: 0 }),
  draw,
  generate: (layout, palette) => toImage(draw(layout), palette),
};
