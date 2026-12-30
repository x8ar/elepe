// The plate counter (R2-D4, route A) is live text in a font made from the
// plate's own pixel glyphs (`PLATE_GLYPHS`, sheets/glyphs.mjs), 5 art px tall
// with nothing below the line. `fonts.mjs` writes the file and checks it.
import { fileURLToPath } from "node:url";

import { buildPixelFont, checkFont } from "./pixel-font.mjs";
import { PLATE_GLYPHS } from "./sheets/glyphs.mjs";

export const PLATE_FONT_FILE = fileURLToPath(
  new URL("../../src/assets/fonts/plate/plate-digits.otf", import.meta.url),
);

/** The bytes of the plate font. The same bytes on every run. */
export const buildPlateFont = () => buildPixelFont({ familyName: "Plate Digits", glyphs: PLATE_GLYPHS, ascent: 5 });

/** Whether the file at `target` holds a fresh build; otherwise why not. */
export const checkPlateFont = (target = PLATE_FONT_FILE) => checkFont(target, buildPlateFont());
