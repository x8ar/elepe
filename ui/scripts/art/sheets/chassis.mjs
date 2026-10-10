// First-pass chassis sheet: the SL-1200-inspired body of the device (sage),
// with the top bar strip, the display recess and its glass glints, the
// platter well with a static strobe-dot rim, the arm base, the key wells with
// idle caps, the target light slot and the sleeve bay. Every position comes
// from design/art/layout.json. Text is never drawn here.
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
  setPixel,
  sink,
  strokeMask,
  subtract,
  toImage,
} from "../draw.mjs";

/** Size of the one pixel diagonal step cut from each body corner. */
const BODY_CUT = 4;
/** Side of the triangular glass glints. */
const GLINT = 4;
const STROBE_DOTS = 60;
/** Pixels between a key well and its cap. */
const KEY_INSET = 3;
/** Radii of the arm base rings, from the plate inward. */
const ARM_RING = 13;
const ARM_CAP = 8;
const ARM_PIVOT = 2;

/** A GLINT-sided triangle growing from the corner (x, y) in direction (sx, sy). */
function glint(canvas, x, y, sx, sy) {
  for (let dy = 0; dy < GLINT; dy++) {
    for (let dx = 0; dx < GLINT - dy; dx++) setPixel(canvas, x + sx * dx, y + sy * dy, MIST);
  }
}

/**
 * Rounds the same way on both sides of zero, with ties (a dot exactly halfway
 * between two pixels, such as 65 * sin 30 degrees) always rounding outward,
 * so floating point noise cannot break the symmetry of a ring of dots.
 */
const snap = (v) => Math.sign(v) * Math.round(Math.abs(v) + 1e-6);

function strobeDots(canvas, cx, cy, radius) {
  for (let k = 0; k < STROBE_DOTS; k++) {
    const angle = -Math.PI / 2 + (2 * Math.PI * k) / STROBE_DOTS;
    const [dx, dy] = [snap(radius * Math.cos(angle)), snap(radius * Math.sin(angle))];
    setPixel(canvas, cx + dx, cy + dy, MIST);
  }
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
  strobeDots(c, sx, sy, wellR - 3);

  // Arm base: a raised plate, an engraved ring, a cap and the pivot.
  const { x: ax, y: ay } = anchors.armPivot;
  const pivot = [ax, ay];
  const plate = discMask(c, ax, ay, (layers.armBase.w - 2) / 2);
  raise(c, plate, { fill: SHADE, light: MIST, dark: SHADE, centre: pivot });
  strokeMask(c, discMask(c, ax, ay, ARM_RING), INK);
  const cap = discMask(c, ax, ay, ARM_CAP);
  raise(c, cap, { fill: SAGE, light: MIST, dark: SHADE, centre: pivot });
  fillMask(c, discMask(c, ax, ay, ARM_PIVOT), INK);

  sink(c, rect(layers.targetLight), { fill: INK, shadow: INK, lip: SHADE });

  // Key wells with idle caps.
  for (const name of ["keyStartStop", "key33", "key45"]) {
    const key = layers[name];
    sink(c, rect(key), { fill: SHADE, shadow: SHADE, lip: MIST });
    const [kx, ky] = [key.x + KEY_INSET, key.y + KEY_INSET];
    const keycap = rectMask(c, kx, ky, key.w - 2 * KEY_INSET, key.h - 2 * KEY_INSET);
    raise(c, keycap, { fill: SAGE, light: MIST, dark: SHADE });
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
