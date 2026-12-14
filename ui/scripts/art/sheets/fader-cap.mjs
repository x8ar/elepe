// Fader-cap sheet: the cap of the volume fader, 9 x 13, anchored at its centre
// pixel (4, 6) so that the anchor sits on the value's column and on the
// slot's middle row. Two frames: idle, then held (shown while the cap is being
// dragged: the ribs move one row down). No disabled frame: a disabled fader
// hides its cap, so the device never shows a made-up value (design.md,
// "Amendment: Volume fader and lower-left block").
//
// An `ink` outline, a `shade` body with `sage` ribs on every other row and a
// `mist` line across the middle, as in the approved sketch (SL-1200 pitch
// fader). The line replaces the rib on the anchor row. Its size and anchor are
// the `CAP` constants that the layout's cap rule reads.
import { INK, MIST, SAGE, SHADE, rectMask, fillMask, toImage } from "../draw.mjs";
import { CAP } from "../layout.mjs";
import { strip } from "./parts.mjs";

/** Rows of the body that carry a rib, in the idle frame and in the held frame. */
const RIBS = { idle: [2, 4, 8, 10], held: [3, 5, 9, 11] };

/** The cap does not depend on the layout: its size is the `CAP` constant. */
export function draw() {
  return strip(CAP.w, CAP.h, 2, (c, index) => {
    fillMask(c, rectMask(c, 0, 0, CAP.w, CAP.h), INK);
    fillMask(c, rectMask(c, 1, 1, CAP.w - 2, CAP.h - 2), SHADE);
    for (const y of index === 0 ? RIBS.idle : RIBS.held) fillMask(c, rectMask(c, 1, y, CAP.w - 2, 1), SAGE);
    fillMask(c, rectMask(c, 1, CAP.anchor.y, CAP.w - 2, 1), MIST);
  });
}

export default {
  name: "fader-cap",
  count: 2,
  frame: () => ({ w: CAP.w, h: CAP.h }),
  anchor: () => ({ ...CAP.anchor }),
  draw,
  generate: (_layout, palette) => toImage(draw(), palette),
};
