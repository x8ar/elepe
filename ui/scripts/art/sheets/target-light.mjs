// Target-light sheet: the small lamp beside the arm rest, 8 x 12 in two frames,
// off then on. Both frames are the hand-drawn masters in design/art/retouched/
// (`target-light-off.png`, `target-light-on.png`), side by side. The lamp is
// lit while the needle is lifted.
import { fromImage } from "../draw.mjs";
import { readMaster } from "../tonearm.mjs";

const STATES = ["off", "on"];

function generate({ layers }) {
  const { w, h } = layers.targetLight;
  const out = { width: w * STATES.length, height: h, data: new Uint8Array(w * STATES.length * h * 4) };
  STATES.forEach((state, index) => {
    const master = readMaster(`target-light-${state}`);
    if (master.width !== w || master.height !== h) {
      throw new Error(`target-light-${state}.png is ${master.width}x${master.height}, the layout expects ${w}x${h}`);
    }
    for (let y = 0; y < h; y++) {
      out.data.set(master.data.subarray(y * w * 4, (y + 1) * w * 4), (y * out.width + index * w) * 4);
    }
  });
  return out;
}

export default {
  name: "target-light",
  count: STATES.length,
  frame: ({ layers }) => ({ w: layers.targetLight.w, h: layers.targetLight.h }),
  anchor: () => ({ x: 0, y: 0 }),
  draw: (layout, palette) => fromImage(generate(layout), palette),
  generate,
};
