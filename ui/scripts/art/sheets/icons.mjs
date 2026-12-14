// Icons sheet: the 7 by 7 symbols of the panels, in mist on a clear ground:
// play, pause, back, history and settings (a gear). The pin, minimize and
// close buttons of the top bar, and the settings button there, live in the
// `titlebar` sheet. The UI looks a frame up by its position in ICON_FRAMES.
import { MIST, toImage } from "../draw.mjs";
import { BACK, GEAR, HISTORY, PAUSE, PLAY } from "./glyphs.mjs";
import { stamp, strip } from "./parts.mjs";

const SIZE = 7;
const ICONS = [PLAY, PAUSE, BACK, HISTORY, GEAR];
export const ICON_FRAMES = ["play", "pause", "back", "history", "settings"];

export const draw = () => strip(SIZE, SIZE, ICONS.length, (c, i) => stamp(c, ICONS[i], 0, 0, MIST));

export default {
  name: "icons",
  count: ICONS.length,
  frame: () => ({ w: SIZE, h: SIZE }),
  anchor: () => ({ x: 0, y: 0 }),
  draw,
  generate: (layout, palette) => toImage(draw(layout), palette),
};
