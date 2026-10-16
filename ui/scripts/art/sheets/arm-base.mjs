// Arm-base sheet: where the arm meets the turntable, static, 42 x 42 (the
// `armBase` layer). It lies over the chassis and under the arm, the cueing
// lever and the shadow. Drawn from the layout: the pivot pixel is the anchor.
//
// A dark disc with a shade ring; a light inner plate, lit from the upper left,
// with the arm lock (a silver L-shaped wing) on its upper right; the knurled
// anti-skating dial on the right of the rim; the lift platform under the arm;
// and the arm rest, a small post on the chassis side of the tube where the
// arm lies at rest.
//
// Shading is laid on the (x + y) lattice of the device, not of this frame (the
// frame's corner is at an odd lattice position), so the checkers continue the
// ones of the chassis and the arm.
import {
  INK,
  MIST,
  SAGE,
  SHADE,
  createCanvas,
  discMask,
  fillMask,
  raise,
  rectMask,
  setPixel,
  strokeMask,
  toImage,
} from "../draw.mjs";

/** Radii of the disc, its shade ring's inner edge, the dark field and the plate, in pixels. */
const DISC = 20;
const RING_INNER = 16;
const PLATE = 12;
/** The anti-skating dial: centre as an offset from the pivot, and radius. */
const DIAL = { dx: 15, dy: 1, radius: 4 };
/** The lift platform, in frame coordinates. */
const PLATFORM = { x: 15, y: 29, w: 14, h: 5 };
/** The arm rest: a post beside the tube at the rest pose, in frame coordinates, outline included. */
const POST = { x: 27, y: 35, w: 4, h: 5 };

/**
 * The arm lock, a silver L-shaped wing, as rows of text from frame position
 * (29, 8): `#` ink, `M` mist, `s` sage, `d` shade, anything else is left alone.
 */
const LOCK = {
  at: { x: 29, y: 8 },
  rows: [
    ".###.....",
    "#MMs#....",
    "#MMs#....",
    "#MMs#....",
    "#MMs####.",
    "#MMMMMMs#",
    "#Mssssss#",
    ".#######.",
  ],
};
const LEGEND = { "#": INK, M: MIST, s: SAGE, d: SHADE };

function paint(canvas, { at, rows }) {
  rows.forEach((row, dy) => {
    [...row].forEach((cell, dx) => {
      if (cell in LEGEND) setPixel(canvas, at.x + dx, at.y + dy, LEGEND[cell]);
    });
  });
}

/** Whether the device lattice position of a frame pixel is even. */
const onLattice = (layout, x, y) => (x + layout.layers.armBase.x + y + layout.layers.armBase.y) % 2 === 0;

/** The plate's tone: mostly mist (it is silver, lit from the upper left), sage toward the lower right and a thin shade edge, each step a checker. */
function plateTone(layout, x, y, centre) {
  const lit = (x - centre.x + (y - centre.y)) / Math.SQRT2;
  const checker = onLattice(layout, x, y);
  if (lit <= 1.5) return MIST;
  if (lit <= 3) return checker ? MIST : SAGE;
  if (lit <= 6.5) return SAGE;
  if (lit <= 8) return checker ? SAGE : SHADE;
  return SHADE;
}

export function draw(layout) {
  const { armBase: layer } = layout.layers;
  const { armPivot } = layout.anchors;
  const centre = { x: armPivot.x - layer.x, y: armPivot.y - layer.y };
  const c = createCanvas(layer.w, layer.h);

  // The dark disc: ink outline and field, a shade ring between them.
  const disc = discMask(c, centre.x, centre.y, DISC);
  fillMask(c, disc, SHADE);
  fillMask(c, discMask(c, centre.x, centre.y, RING_INNER), INK);
  strokeMask(c, disc, INK);

  // The inner plate, raised and lit from the upper left.
  const plate = discMask(c, centre.x, centre.y, PLATE);
  raise(c, plate, { fill: SAGE, light: MIST, dark: SHADE, centre: [centre.x, centre.y] });
  for (let y = 0; y < c.height; y++) {
    for (let x = 0; x < c.width; x++) {
      if (Math.hypot(x - centre.x, y - centre.y) <= PLATE - 2) setPixel(c, x, y, plateTone(layout, x, y, centre));
    }
  }

  // The lift platform under the arm.
  raise(c, rectMask(c, PLATFORM.x, PLATFORM.y, PLATFORM.w, PLATFORM.h), { fill: SAGE, light: MIST, dark: SHADE });

  // The arm lock.
  paint(c, LOCK);

  // The anti-skating dial: a raised, knurled silver disc with a pointer at its centre.
  const dial = { x: centre.x + DIAL.dx, y: centre.y + DIAL.dy };
  raise(c, discMask(c, dial.x, dial.y, DIAL.radius), { fill: SAGE, light: MIST, dark: SHADE, centre: [dial.x, dial.y] });
  for (let y = dial.y - 3; y <= dial.y + 3; y++) {
    for (let x = dial.x - 3; x <= dial.x + 3; x++) {
      if (Math.hypot(x - dial.x, y - dial.y) <= 3) setPixel(c, x, y, onLattice(layout, x, y) ? MIST : SAGE);
    }
  }
  setPixel(c, dial.x, dial.y, INK);

  // The arm rest.
  raise(c, rectMask(c, POST.x, POST.y, POST.w, POST.h), { fill: SAGE, light: MIST, dark: SHADE });
  return c;
}

export default {
  name: "arm-base",
  count: 1,
  frame: ({ layers }) => ({ w: layers.armBase.w, h: layers.armBase.h }),
  anchor: ({ layers, anchors }) => ({ x: anchors.armPivot.x - layers.armBase.x, y: anchors.armPivot.y - layers.armBase.y }),
  draw,
  generate: (layout, palette) => toImage(draw(layout), palette),
};
