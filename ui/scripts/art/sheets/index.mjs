// The registry of generated sheets. Each sheet has `name`, `count` (frames),
// `frame(layout)` (frame size), `anchor(layout)` (origin inside a frame),
// `draw(layout)` (an indexed canvas) and `generate(layout, palette)` (an RGBA
// image, deterministic).
import { readLayout } from "../layout.mjs";
import { loadPalette } from "../palette.mjs";
import chassis from "./chassis.mjs";
import flip from "./flip.mjs";
import labelRing from "./label-ring.mjs";
import lid from "./lid.mjs";
import record from "./record.mjs";
import rings from "./rings.mjs";
import sheen from "./sheen.mjs";
import strobe from "./strobe.mjs";

export const SHEETS = [chassis, lid, record, rings, strobe, sheen, labelRing, flip];

/** Renders every registered sheet: a Map from sheet name to image. */
export function renderSheets(layout = readLayout(), palette = loadPalette()) {
  return new Map(SHEETS.map((sheet) => [sheet.name, sheet.generate(layout, palette)]));
}
