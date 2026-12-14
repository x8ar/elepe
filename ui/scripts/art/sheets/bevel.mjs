// Bevel sheet: three 9 by 9 frames for CSS `border-image`, sliced 4 pixels
// from each side (`border-image-slice: 4 fill`): the corners are the 4 by 4
// pieces, and the single middle pixel of each edge and of the inside is the
// part that stretches. Button is raised, panel is sunk, scroll is the dark
// groove of a scrollbar. The corners are stepped (one pixel is cut).
import { INK, MIST, SAGE, SHADE, createCanvas, raise, rectMask, sink, toImage } from "../draw.mjs";
import { strip } from "./parts.mjs";

const SIZE = 9;
const STYLES = [
  ["button", (c, shape) => raise(c, shape, { fill: SAGE, light: MIST, dark: SHADE })],
  ["panel", (c, shape) => sink(c, shape, { fill: SHADE, shadow: SHADE, lip: SAGE })],
  ["scroll", (c, shape) => sink(c, shape, { fill: INK, shadow: INK, lip: SHADE })],
];
export const BEVEL_FRAMES = STYLES.map(([name]) => name);

export const draw = () =>
  strip(SIZE, SIZE, STYLES.length, (c, index) => {
    STYLES[index][1](c, rectMask(createCanvas(SIZE, SIZE), 0, 0, SIZE, SIZE, 1));
  });

export default {
  name: "bevel",
  count: STYLES.length,
  frame: () => ({ w: SIZE, h: SIZE }),
  anchor: () => ({ x: 0, y: 0 }),
  draw,
  generate: (layout, palette) => toImage(draw(layout), palette),
};
