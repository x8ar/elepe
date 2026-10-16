// Arm-down sheet: the tonearm with the stylus in the groove, 13 frames: one
// per groove of the 12 steps of a side's progress, then the runout. It is the
// first 13 frames of the arm strip (see rotsprite-arm.mjs); `arm-up` adds the rest.
import { fromImage } from "../draw.mjs";
import { armFrame, armStrip, firstFrames } from "./rotsprite-arm.mjs";

const COUNT = 13;
const generate = (layout, palette) => firstFrames(armStrip(layout, palette), COUNT, armFrame(layout).w);

export default {
  name: "arm-down",
  count: COUNT,
  frame: (layout) => {
    const { w, h } = armFrame(layout);
    return { w, h };
  },
  anchor: (layout) => armFrame(layout).anchor,
  draw: (layout, palette) => fromImage(generate(layout, palette), palette),
  generate,
};
