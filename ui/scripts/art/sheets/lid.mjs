// Lid sheet: the closed dust cover that hides the deck while no Spotify
// session exists (the connect screen). It covers the platter well and the arm
// base: from the top left of the platter to the right edge of the arm base,
// and as tall as the platter. The glass is shade with two diagonal
// reflections, hinge knuckles run along its top and a handle sits at the
// bottom. Positions come from the `platter` and `armBase` layers.
import {
  INK,
  MIST,
  SAGE,
  SHADE,
  bevel,
  createCanvas,
  erode,
  fillMask,
  raise,
  rectMask,
  setPixel,
  strokeMask,
  toImage,
} from "../draw.mjs";

/** Size of the one pixel diagonal step cut from each corner. */
const CUT = 4;
/** The glass reflections: the diagonals x + y inside these ranges, every other one. */
const REFLECTIONS = [
  [60, 74],
  [96, 102],
];
/** Air between the reflections and the edge. */
const MARGIN = 6;
const KNUCKLE = { w: 20, h: 4, y: 5, fromLeft: 24, fromRight: 44 };
const HANDLE = { w: 30, h: 5, fromBottom: 12 };

const frame = ({ layers }) => ({
  w: layers.armBase.x + layers.armBase.w - layers.platter.x,
  h: layers.platter.h,
});

export function draw({ layers }) {
  const { w, h } = frame({ layers });
  const c = createCanvas(w, h);
  const body = rectMask(c, 0, 0, w, h, CUT);
  fillMask(c, body, SHADE);

  for (let y = MARGIN; y < h - MARGIN; y++) {
    for (let x = MARGIN; x < w - MARGIN; x++) {
      const diagonal = x + y;
      const reflected = REFLECTIONS.some(([from, to]) => diagonal >= from && diagonal < to);
      if (reflected && diagonal % 2 === 0) setPixel(c, x, y, SAGE);
    }
  }

  strokeMask(c, body, INK);
  bevel(c, erode(c, body), { light: MIST, dark: INK, mid: SAGE });

  for (const x of [KNUCKLE.fromLeft, w - KNUCKLE.fromRight]) {
    raise(c, rectMask(c, x, KNUCKLE.y, KNUCKLE.w, KNUCKLE.h), {
      fill: SAGE,
      light: MIST,
      dark: SHADE,
    });
  }
  const handle = rectMask(c, (w - HANDLE.w) / 2, h - HANDLE.fromBottom, HANDLE.w, HANDLE.h);
  raise(c, handle, { fill: SAGE, light: MIST, dark: SHADE });
  return c;
}

export default {
  name: "lid",
  count: 1,
  frame,
  anchor: () => ({ x: 0, y: 0 }),
  draw,
  generate: (layout, palette) => toImage(draw(layout), palette),
};
