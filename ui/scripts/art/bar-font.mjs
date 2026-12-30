// The word beside the update key in the top bar is live text in a small font of
// its own (`BAR_GLYPHS`, sheets/glyphs.mjs): capitals of 7 art px, so that it is
// smaller than the wordmark, which the main face cannot be and stay sharp.
// `fonts.mjs` writes the file and checks it.
import { fileURLToPath } from "node:url";

import { buildPixelFont } from "./pixel-font.mjs";
import { BAR_GLYPHS } from "./sheets/glyphs.mjs";

export const BAR_FONT_FILE = fileURLToPath(new URL("../../src/assets/fonts/bar/bar-letters.otf", import.meta.url));

/** The words the font is drawn for. Another word may need more letters. */
export const BAR_WORDS = ["Update", "What's new"];

/** The bytes of the font. The same bytes on every run. */
export const buildBarFont = () =>
  buildPixelFont({ familyName: "Bar Letters", glyphs: BAR_GLYPHS, ascent: 7, descent: 2 });
