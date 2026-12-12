// Keys sheet: the Drop/Lift key of the deck (the big start/stop key, a real
// button since G3 D1), idle and pressed, two frames. A frame is as large as the
// `keyStartStop` layer. The idle frame repeats the chassis, with a legend in
// ink added on the cap (a play triangle and a stop square); a pressed key has
// its cap sunk and the legend in mist. The 33 and 45 frames are retired: the
// engraved "33 1/3" plate is drawn in the `chassis` sheet.
import { INK, MIST, SAGE, SHADE, raise, rectMask, sink, toImage } from "../draw.mjs";
import { PLAY_WIDE, STOP } from "./glyphs.mjs";
import { stamp, strip } from "./parts.mjs";

/** Pixels between a key well and its cap, as in the chassis. */
const KEY_INSET = 3;
/** Pixels between the pieces of a legend. */
const GAP = 3;

/** The legend is a box and the bitmaps in it, each with its offset in the box. */
const LEGEND = {
  w: PLAY_WIDE[0].length + GAP + STOP[0].length,
  h: PLAY_WIDE.length,
  pieces: [
    [PLAY_WIDE, 0, 0],
    [STOP, PLAY_WIDE[0].length + GAP, 1],
  ],
};

const frame = ({ layers }) => ({ w: layers.keyStartStop.w, h: layers.keyStartStop.h });

export function draw(layout) {
  const { w, h } = frame(layout);
  return strip(w, h, 2, (c, index) => {
    const pressed = index === 1;
    sink(c, rectMask(c, 0, 0, w, h), { fill: SHADE, shadow: SHADE, lip: MIST });
    const [cw, ch] = [w - 2 * KEY_INSET, h - 2 * KEY_INSET];
    const cap = rectMask(c, KEY_INSET, KEY_INSET, cw, ch);
    if (pressed) sink(c, cap, { fill: SHADE, shadow: INK, lip: SAGE });
    else raise(c, cap, { fill: SAGE, light: MIST, dark: SHADE });

    const [lx, ly] = [KEY_INSET + ((cw - LEGEND.w) >> 1), KEY_INSET + ((ch - LEGEND.h) >> 1)];
    for (const [bitmap, dx, dy] of LEGEND.pieces) stamp(c, bitmap, lx + dx, ly + dy, pressed ? MIST : INK);
  });
}

export default {
  name: "keys",
  count: 2,
  frame,
  anchor: () => ({ x: 0, y: 0 }),
  draw,
  generate: (layout, palette) => toImage(draw(layout), palette),
};
