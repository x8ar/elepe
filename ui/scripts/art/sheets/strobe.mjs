// Strobe sheet: the dots on the rim of the platter well, animated. Each frame
// repaints the rim band and the 36 dots of the chassis on the same pixels, so
// it lies exactly over the static dots. Two dots in every six are lit (mist)
// and the rest are dim (sage); each frame moves the pattern on by one dot, so
// six frames make a loop. The UI picks the frame from the phase of the
// platter; at most 10 frames a second, so it reads as motion, not flashing.
import { MIST, SAGE, SHADE, discMask, fillMask, subtract, toImage } from "../draw.mjs";
import { stampDot, strip, strobeDotCentres } from "./parts.mjs";

const FRAMES = 6;
/** Dots lit in each run of six. */
const LIT = 2;

const frame = ({ layers }) => ({ w: layers.platter.w, h: layers.platter.h });

/** The rim band of the chassis: inside the well's edge, outside the record. */
function bandMask(c, mid, { layers }) {
  const wellR = (layers.platter.w - 1) / 2;
  const recordR = (layers.record.w - 1) / 2;
  return subtract(discMask(c, mid, mid, wellR - 2), discMask(c, mid, mid, recordR));
}

export function draw({ layers }) {
  const { w, h } = frame({ layers });
  const mid = (w - 1) / 2;
  const centres = strobeDotCentres();
  return strip(w, h, FRAMES, (c, index) => {
    fillMask(c, bandMask(c, mid, { layers }), SHADE);
    centres.forEach((centre, k) => {
      stampDot(c, mid, mid, centre, (k - index + FRAMES) % 6 < LIT ? MIST : SAGE);
    });
  });
}

export default {
  name: "strobe",
  count: FRAMES,
  frame,
  anchor: ({ layers }) => ({ x: (layers.platter.w - 1) / 2, y: (layers.platter.h - 1) / 2 }),
  draw,
  generate: (layout, palette) => toImage(draw(layout), palette),
};
