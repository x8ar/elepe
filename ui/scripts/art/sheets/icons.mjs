// Icons sheet: the symbols of the panels, in mist on a clear ground: play,
// pause, back, history and settings (a gear). They are 7 by 7, except the back
// arrow, 8 wide by 7 tall. Every frame is 9 by 7, so that the 7-wide icons sit
// at column 1 (centred, where a 7-wide frame put them) and the back arrow at
// column 0, its spare column on the right. The pin, minimize and close buttons
// of the top bar, and the settings button there, live in the `titlebar` sheet.
// The UI looks a frame up by its position in ICON_FRAMES.
import { MIST, toImage } from "../draw.mjs";
import { BACK, GEAR, HISTORY, PAUSE, PLAY } from "./glyphs.mjs";
import { stamp, strip } from "./parts.mjs";

const FRAME = { w: 9, h: 7 };
const ICONS = [PLAY, PAUSE, BACK, HISTORY, GEAR];
export const ICON_FRAMES = ["play", "pause", "back", "history", "settings"];

/** Centred in the frame; a glyph that leaves one spare column leaves it on the right. */
const startColumn = (glyph) => Math.floor((FRAME.w - glyph[0].length) / 2);

export const draw = () =>
  strip(FRAME.w, FRAME.h, ICONS.length, (c, i) => stamp(c, ICONS[i], startColumn(ICONS[i]), 0, MIST));

export default {
  name: "icons",
  count: ICONS.length,
  frame: () => ({ ...FRAME }),
  anchor: () => ({ x: 0, y: 0 }),
  draw,
  generate: (layout, palette) => toImage(draw(layout), palette),
};
