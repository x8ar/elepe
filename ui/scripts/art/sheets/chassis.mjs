// First-pass chassis sheet: the SL-1200-inspired body of the device (sage),
// with the top bar strip, the display recess and its glass glints, the
// platter well with a static strobe-dot rim, the start/stop key well with its
// idle cap, the engraved "33 1/3" speed plate, the
// target light well, the volume fader (slot, rim, lip, scale and speaker
// glyphs; the cap is the `fader-cap` sheet) and the sleeve bay. The arm base is not drawn here (the
// `arm-base` sheet draws it). Every position comes from design/art/layout.json.
// Text is never drawn here.
//
// Later sheets overlay parts of this one (strobe, keys, display-frame); the
// static versions here keep the first mockup readable as a device.
import {
  INK,
  MIST,
  SAGE,
  SHADE,
  bevel,
  createCanvas,
  discMask,
  erode,
  fillMask,
  intersect,
  raise,
  rectMask,
  sink,
  strokeMask,
  subtract,
  toImage,
} from "../draw.mjs";
import { speakerSpots } from "../layout.mjs";
import { DIGITS, SLASH, SPEAKER_LOUD, SPEAKER_QUIET } from "./glyphs.mjs";
import { glint, stamp, stampDot, strobeDotCentres } from "./parts.mjs";

/** Size of the one pixel diagonal step cut from each body corner. */
const BODY_CUT = 4;
/** Pixels between a key well and its cap. */
const KEY_INSET = 3;

/** The engraved "33 1/3": the pieces left to right, each with its glyph, and the pixels of air before it. */
const PLATE_TEXT = [
  [DIGITS[3], 0],
  [DIGITS[3], 1],
  [DIGITS[1], 4],
  [SLASH, 1],
  [DIGITS[3], 1],
];
const PLATE_TEXT_W = PLATE_TEXT.reduce((sum, [glyph, gap]) => sum + gap + glyph[0].length, 0);
const PLATE_TEXT_H = DIGITS[3].length;

/** Ticks of the volume scale: 11, every 10 percent, longer at 0, 50 and 100. */
const TICKS = 11;
const TICK_TALL = 3;
const TICK_SHORT = 2;

/** The static strobe dots: all of them lit. The `strobe` sheet animates them. */
function strobeDots(canvas, cx, cy) {
  for (const centre of strobeDotCentres()) stampDot(canvas, cx, cy, centre, MIST);
}

export function draw({ size, layers, anchors }) {
  const c = createCanvas(size.width, size.height);
  const rect = ({ x, y, w, h }) => rectMask(c, x, y, w, h);

  // Body, top bar strip, outline and a bevel lit from the upper left.
  const { x: bx, y: by, w: bw, h: bh } = layers.chassis;
  const body = rectMask(c, bx, by, bw, bh, BODY_CUT);
  fillMask(c, body, SAGE);
  fillMask(c, intersect(rect(layers.topBar), body), SHADE);
  strokeMask(c, body, INK);
  bevel(c, erode(c, body), { light: MIST, dark: SHADE, mid: SAGE });
  const bar = layers.topBar;
  fillMask(c, rectMask(c, bar.x + 1, bar.y + bar.h, bar.w - 2, 1), INK);
  fillMask(c, rectMask(c, bar.x + 1, bar.y + bar.h + 1, bar.w - 2, 1), MIST);

  // Display recess: dark glass, a lit lip below and to the right, hard glints.
  sink(c, rect(layers.display), { fill: SHADE, shadow: SHADE, lip: SAGE });
  const { x, y, w, h } = layers.display;
  glint(c, x + 2, y + 2, 1, 1);
  glint(c, x + w - 3, y + h - 3, -1, -1);

  // Platter well: INK mat, rim band with static strobe dots, space for the record.
  const { x: sx, y: sy } = anchors.spindle;
  const wellR = (layers.platter.w - 1) / 2;
  const recordR = (layers.record.w - 1) / 2;
  const spindle = [sx, sy];
  sink(c, discMask(c, sx, sy, wellR), { fill: INK, shadow: SHADE, lip: SAGE, centre: spindle });
  fillMask(c, subtract(discMask(c, sx, sy, wellR - 2), discMask(c, sx, sy, recordR)), SHADE);
  strobeDots(c, sx, sy);

  // The arm base is its own sheet (`arm-base`), so a retouch of it never makes
  // this large sheet stale: the body is left plain under it.

  // Target light well, beside the headshell at rest.
  sink(c, rect(layers.targetLight), { fill: INK, shadow: INK, lip: SHADE });

  // Volume fader: a shade rim round the ink channel, a lit lip below it, the
  // scale above and a speaker at each end. The cap is the `fader-cap` sheet.
  const slot = layers.volumeSlot;
  fillMask(c, rectMask(c, slot.x - 1, slot.y - 1, slot.w + 2, slot.h + 2), SHADE);
  fillMask(c, rect(slot), INK);
  fillMask(c, rectMask(c, slot.x - 1, slot.y + slot.h + 1, slot.w + 2, 1), MIST);
  for (let i = 0; i < TICKS; i++) {
    const tall = i % 5 === 0;
    const height = tall ? TICK_TALL : TICK_SHORT;
    const tx = slot.x + Math.round((i * (slot.w - 1)) / (TICKS - 1));
    fillMask(c, rectMask(c, tx, slot.y - 2 - height, 1, height), INK);
  }
  const spots = speakerSpots({ layers });
  stamp(c, SPEAKER_QUIET, spots.quiet.x, spots.quiet.y, INK);
  stamp(c, SPEAKER_LOUD, spots.loud.x, spots.loud.y, INK);

  // The start/stop key well with its idle cap (the real Drop/Lift key is drawn over it by the `keys` sheet).
  const key = layers.keyStartStop;
  sink(c, rect(key), { fill: SHADE, shadow: SHADE, lip: MIST });
  const [kx, ky] = [key.x + KEY_INSET, key.y + KEY_INSET];
  raise(c, rectMask(c, kx, ky, key.w - 2 * KEY_INSET, key.h - 2 * KEY_INSET), { fill: SAGE, light: MIST, dark: SHADE });

  // The engraved "33 1/3" plate (G3 P3): an ink outline, a shade face, a mist lip on the lower and right inner
  // edges (as a sunk panel) and the mist text centred in the face, off the lip. It is not a key.
  const plate = layers.speedPlate;
  fillMask(c, rect(plate), INK);
  fillMask(c, rectMask(c, plate.x + 1, plate.y + 1, plate.w - 2, plate.h - 2), SHADE);
  fillMask(c, rectMask(c, plate.x + 1, plate.y + plate.h - 2, plate.w - 2, 1), MIST);
  fillMask(c, rectMask(c, plate.x + plate.w - 2, plate.y + 1, 1, plate.h - 2), MIST);
  const face = { x: plate.x + 1, y: plate.y + 1, w: plate.w - 3, h: plate.h - 3 };
  let tx = face.x + ((face.w - PLATE_TEXT_W) >> 1);
  const ty = face.y + ((face.h - PLATE_TEXT_H) >> 1);
  for (const [glyph, gap] of PLATE_TEXT) {
    tx += gap;
    stamp(c, glyph, tx, ty, MIST);
    tx += glyph[0].length;
  }

  // Sleeve bay: the inside (86 by 86 for the 90 by 90 layer) is left plain for the cover.
  sink(c, rect(layers.bay), { fill: SHADE, shadow: SHADE, lip: MIST });

  return c;
}

export default {
  name: "chassis",
  count: 1,
  frame: (layout) => ({ w: layout.size.width, h: layout.size.height }),
  anchor: () => ({ x: 0, y: 0 }),
  draw,
  generate: (layout, palette) => toImage(draw(layout), palette),
};
