// The registry of generated sheets. Each sheet has `name`, `count` (frames),
// `frame(layout)` (frame size), `anchor(layout)` (origin inside a frame),
// `draw(layout)` (an indexed canvas) and `generate(layout, palette)` (an RGBA
// image, deterministic).
import { readLayout } from "../layout.mjs";
import { loadPalette } from "../palette.mjs";
import arm from "./arm.mjs";
import armBase from "./arm-base.mjs";
import armDown from "./arm-down.mjs";
import armShadow from "./arm-shadow.mjs";
import armUp from "./arm-up.mjs";
import bevel from "./bevel.mjs";
import chassis from "./chassis.mjs";
import cueLever from "./cue-lever.mjs";
import displayFrame from "./display-frame.mjs";
import flip from "./flip.mjs";
import icons from "./icons.mjs";
import keys from "./keys.mjs";
import labelRing from "./label-ring.mjs";
import lid from "./lid.mjs";
import record from "./record.mjs";
import rings from "./rings.mjs";
import sheen from "./sheen.mjs";
import strobe from "./strobe.mjs";
import targetLight from "./target-light.mjs";
import titlebar from "./titlebar.mjs";

export const SHEETS = [
  chassis,
  lid,
  record,
  rings,
  strobe,
  sheen,
  labelRing,
  flip,
  arm,
  armShadow,
  armBase,
  cueLever,
  armDown,
  armUp,
  targetLight,
  keys,
  titlebar,
  icons,
  displayFrame,
  bevel,
];

/** Renders every registered sheet: a Map from sheet name to image. */
export function renderSheets(layout = readLayout(), palette = loadPalette()) {
  return new Map(SHEETS.map((sheet) => [sheet.name, sheet.generate(layout, palette)]));
}
