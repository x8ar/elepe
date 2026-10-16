// Arm-up sheet: the tonearm lifted off the record, 14 frames: the 12 groove
// angles, the runout and the rest. Frame size, anchor and angles are in
// rotsprite-arm.mjs and ../tonearm.mjs. The pose at each angle is the one of `arm-down`;
// what makes it read as lifted is left to the retouch (design.md fixes no cue).
import { fromImage } from "../draw.mjs";
import { armFrame, armStrip } from "./rotsprite-arm.mjs";

const generate = (layout, palette) => armStrip(layout, palette);

export default {
  name: "arm-up",
  count: 14,
  frame: (layout) => {
    const { w, h } = armFrame(layout);
    return { w, h };
  },
  anchor: (layout) => armFrame(layout).anchor,
  draw: (layout, palette) => fromImage(generate(layout, palette), palette),
  generate,
};
