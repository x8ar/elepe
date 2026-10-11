// Titlebar sheet: the four buttons of the top bar, each 9 by 9 (the size of
// the text areas in layout.json): settings, pin, minimize and close. An idle
// button is a mist outline and glyph on ink; a pressed button is inverted, ink
// on mist; the pin has a third look, solid, for when it is on. The wordmark is
// live text and is never drawn here. The UI looks a frame up by its position
// in TITLEBAR_FRAMES.
import { INK, MIST, createCanvas, fillMask, rectMask, strokeMask, toImage } from "../draw.mjs";
import { CLOSE, GEAR_SMALL, MINIMIZE, PIN, PIN_SOLID } from "./glyphs.mjs";
import { stamp, strip } from "./parts.mjs";

const SIZE = 9;
/** Where the 5 by 5 glyph sits: one pixel of air inside the outline. */
const GLYPH_AT = 2;

const FRAMES = [
  ["minimize", MINIMIZE, false],
  ["minimize-pressed", MINIMIZE, true],
  ["close", CLOSE, false],
  ["close-pressed", CLOSE, true],
  ["pin", PIN, false],
  ["pin-pressed", PIN, true],
  ["pin-on", PIN_SOLID, true],
  ["settings", GEAR_SMALL, false],
  ["settings-pressed", GEAR_SMALL, true],
];
export const TITLEBAR_FRAMES = FRAMES.map(([name]) => name);

export function draw() {
  return strip(SIZE, SIZE, FRAMES.length, (c, index) => {
    const [, glyph, inverted] = FRAMES[index];
    const button = rectMask(createCanvas(SIZE, SIZE), 0, 0, SIZE, SIZE, 1);
    fillMask(c, button, inverted ? MIST : INK);
    strokeMask(c, button, MIST);
    stamp(c, glyph, GLYPH_AT, GLYPH_AT, inverted ? INK : MIST);
  });
}

export default {
  name: "titlebar",
  count: FRAMES.length,
  frame: () => ({ w: SIZE, h: SIZE }),
  anchor: () => ({ x: 0, y: 0 }),
  draw,
  generate: (layout, palette) => toImage(draw(layout), palette),
};
