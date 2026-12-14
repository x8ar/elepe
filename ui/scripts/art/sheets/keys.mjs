// Keys sheet: the three keys of the deck, each idle and pressed, six frames in
// the order start/stop idle, start/stop pressed, 33 idle, 33 pressed, 45 idle,
// 45 pressed. A frame is as large as the start/stop key (the largest); the
// smaller keys are drawn in its top left corner and the rest is clear. An idle
// frame repeats the chassis, with a legend in ink added on the cap; a pressed
// key has its cap sunk and the legend in mist. Sizes come from the
// `keyStartStop`, `key33` and `key45` layers.
import { INK, MIST, SAGE, SHADE, raise, rectMask, sink, toImage } from "../draw.mjs";
import { DIGITS, PLAY_WIDE, STOP } from "./glyphs.mjs";
import { stamp, strip } from "./parts.mjs";

/** Pixels between a key well and its cap, as in the chassis. */
const KEY_INSET = 3;
/** Pixels between the pieces of a legend. */
const GAP = 3;
const DIGIT_GAP = 1;

const KEYS = ["keyStartStop", "key33", "key45"];

/** A legend is a box and the bitmaps in it, each with its offset in the box. */
const LEGENDS = {
  keyStartStop: {
    w: PLAY_WIDE[0].length + GAP + STOP[0].length,
    h: PLAY_WIDE.length,
    pieces: [
      [PLAY_WIDE, 0, 0],
      [STOP, PLAY_WIDE[0].length + GAP, 1],
    ],
  },
  key33: numerals(3, 3),
  key45: numerals(4, 5),
};

function numerals(first, second) {
  const [a, b] = [DIGITS[first], DIGITS[second]];
  return {
    w: a[0].length + DIGIT_GAP + b[0].length,
    h: a.length,
    pieces: [
      [a, 0, 0],
      [b, a[0].length + DIGIT_GAP, 0],
    ],
  };
}

const frame = ({ layers }) => ({ w: layers.keyStartStop.w, h: layers.keyStartStop.h });

export function draw(layout) {
  const { w, h } = frame(layout);
  return strip(w, h, 2 * KEYS.length, (c, index) => {
    const name = KEYS[index >> 1];
    const pressed = index % 2 === 1;
    const { w: kw, h: kh } = layout.layers[name];
    sink(c, rectMask(c, 0, 0, kw, kh), { fill: SHADE, shadow: SHADE, lip: MIST });
    const [cw, ch] = [kw - 2 * KEY_INSET, kh - 2 * KEY_INSET];
    const cap = rectMask(c, KEY_INSET, KEY_INSET, cw, ch);
    if (pressed) sink(c, cap, { fill: SHADE, shadow: INK, lip: SAGE });
    else raise(c, cap, { fill: SAGE, light: MIST, dark: SHADE });

    const legend = LEGENDS[name];
    const [lx, ly] = [KEY_INSET + ((cw - legend.w) >> 1), KEY_INSET + ((ch - legend.h) >> 1)];
    for (const [bitmap, dx, dy] of legend.pieces) {
      stamp(c, bitmap, lx + dx, ly + dy, pressed ? MIST : INK);
    }
  });
}

export default {
  name: "keys",
  count: 2 * KEYS.length,
  frame,
  anchor: () => ({ x: 0, y: 0 }),
  draw,
  generate: (layout, palette) => toImage(draw(layout), palette),
};
