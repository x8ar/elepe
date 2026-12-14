// Arm-base sheet: where the arm meets the turntable, static, 42 x 42 (the
// `armBase` layer). It lies over the chassis and under the arm, the cueing
// lever and the shadow. Drawn from the layout: the pivot pixel is the anchor.
//
// Simplified at G2 round 2 (design.md, "Amendment: Tonearm round 2",
// decision 7) after the real SL-1200 base: a few large solid shapes, each with
// its own ink edge and separated from the others by the base field. C is the
// pivot pixel and d the distance from it:
//  - the base, a shade disc d <= 20 with a 1 px ink outline;
//  - the height-adjust ring, 7.5 < d <= 11.5: ink at both edges, sage between,
//    mist on the arc that faces the light (upper left);
//  - the pivot housing, d <= 7.5, in three diagonal bands (mist, sage, shade);
//    the arm's yoke and cap lie on it;
//  - the anti-skating dial at C + (16, -2), radius 2.5: a mist upper-left half,
//    a sage lower-right half and an ink pointer pixel, with an ink outline that
//    joins the base's outline at the rim;
//  - the lift platform and the arm rest post, placed in the arm coordinates of
//    the rest pose, so they follow the rest angle.
// Nothing is checkered or knurled: the old L-shaped lock wing and the checkered
// plate are gone.
import { INK, MIST, SAGE, SHADE, createCanvas, discMask, fillMask, setPixel, strokeMask, toImage } from "../draw.mjs";
import { armCells, armPoses, tubeCentre } from "../tonearm.mjs";

/** Radius of the base disc. */
const DISC = 20;
/** The height-adjust ring: inner edge (the housing's radius), outer edge, and the thickness of each ink edge. */
const RING = { inner: 7.5, outer: 11.5, edge: 1 };
/** The pivot housing's bands, by (x + y) / sqrt 2 from the pivot: mist up to the first, sage up to the second, shade beyond. */
const HOUSING = { mistTo: -2.5, sageTo: 2.5 };
/** Where the mist arc of the ring starts: the cosine of the angle between the ring's direction and the light. */
const RING_LIT = -0.5;
/** The anti-skating dial: centre as an offset from the pivot, and radius. */
const DIAL = { dx: 16, dy: -2, radius: 2.5 };
/** The lift platform, in the rest pose's arm coordinates: along the arm, and across it from the tube's centre line. */
const PLATFORM = { s: [14, 17], n: [-6.5, 3.5] };
/** The arm rest post: along the arm, across it from the tube's centre line, and its details (same coordinates). */
const POST = { s: [14, 19], n: [4.5, 8], cap: 7, notch: { s: [16, 17.1], n: 5.5 } };

/**
 * Draws the pixels of a shape given as a membership test: its body in `sage`,
 * its upper-left edge in `mist` (unless `lit` is false), and a 1 px ink outline
 * round it. `details(x, y)` may give a pixel of the body another tone.
 */
function solid(canvas, inside, { details = () => null, lit = true } = {}) {
  const body = [];
  for (let y = 0; y < canvas.height; y++) {
    for (let x = 0; x < canvas.width; x++) if (inside(x, y)) body.push([x, y]);
  }
  const has = (x, y) => inside(x, y);
  for (const [x, y] of body) {
    const edge = !has(x - 1, y) || !has(x, y - 1);
    setPixel(canvas, x, y, details(x, y) ?? (lit && edge ? MIST : SAGE));
  }
  for (const [x, y] of body) {
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      if (!has(x + dx, y + dy)) setPixel(canvas, x + dx, y + dy, INK);
    }
  }
}

export function draw(layout) {
  const { armBase: layer } = layout.layers;
  const { armPivot } = layout.anchors;
  const centre = { x: armPivot.x - layer.x, y: armPivot.y - layer.y };
  const c = createCanvas(layer.w, layer.h);

  // The base: a shade disc with an ink outline.
  const disc = discMask(c, centre.x, centre.y, DISC);
  fillMask(c, disc, SHADE);
  strokeMask(c, disc, INK);

  // The height-adjust ring and the pivot housing inside it, by distance from the pivot.
  for (let y = 0; y < c.height; y++) {
    for (let x = 0; x < c.width; x++) {
      const [dx, dy] = [x - centre.x, y - centre.y];
      const d = Math.hypot(dx, dy);
      if (d > RING.outer) continue;
      if (d <= RING.inner) {
        const lit = (dx + dy) / Math.SQRT2;
        setPixel(c, x, y, lit <= HOUSING.mistTo ? MIST : lit <= HOUSING.sageTo ? SAGE : SHADE);
      } else if (d <= RING.inner + RING.edge || d > RING.outer - RING.edge) {
        setPixel(c, x, y, INK);
      } else {
        setPixel(c, x, y, (dx + dy) / (Math.SQRT2 * d) <= RING_LIT ? MIST : SAGE);
      }
    }
  }

  // The anti-skating dial: an ink outline that reaches the rim, a mist and a sage half, an ink pointer.
  const dial = { x: centre.x + DIAL.dx, y: centre.y + DIAL.dy };
  for (let y = dial.y - 4; y <= dial.y + 4; y++) {
    for (let x = dial.x - 4; x <= dial.x + 4; x++) {
      const d = Math.hypot(x - dial.x, y - dial.y);
      if (d > DIAL.radius + 1) continue;
      if (d > DIAL.radius) setPixel(c, x, y, INK);
      else setPixel(c, x, y, x - dial.x + (y - dial.y) <= 0 ? MIST : SAGE);
    }
  }
  setPixel(c, dial.x, dial.y, INK);

  // The platform and the post, in the arm coordinates of the rest pose.
  const rest = armPoses(layout).rest;
  const [sin, cos] = [Math.sin((rest * Math.PI) / 180), Math.cos((rest * Math.PI) / 180)];
  /** The offset from the tube's centre line, and the position along the arm, of a frame pixel at the rest pose. */
  const armOf = (x, y) => {
    const [dx, dy] = [x - centre.x, y - centre.y];
    const [s, n] = [-dx * sin + dy * cos, dx * cos + dy * sin];
    return { s, across: n - tubeCentre(s) };
  };
  const covered = new Set(armCells(rest).map((cell) => `${centre.x + cell.x},${centre.y + cell.y}`));
  const between = ([from, to], value) => value >= from && value <= to;

  solid(c, (x, y) => {
    const { s, across } = armOf(x, y);
    return between(PLATFORM.s, s) && between(PLATFORM.n, across);
  });
  solid(
    c,
    (x, y) => {
      const { s, across } = armOf(x, y);
      return between(POST.s, s) && between(POST.n, across) && !covered.has(`${x},${y}`);
    },
    {
      lit: false,
      details: (x, y) => {
        const { s, across } = armOf(x, y);
        if (between(POST.notch.s, s) && across <= POST.notch.n) return INK;
        return across >= POST.cap ? MIST : null;
      },
    },
  );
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
