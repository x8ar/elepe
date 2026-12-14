// The tonearm: its poses and its geometry, and the readers of the two hand
// drawn masters that remain (the target light, `retouched/target-light-off.png`
// and `target-light-on.png`).
//
// Coordinates are pixel-centre coordinates, like `layout.json`: the middle of
// pixel (3, 4) is (3, 4).
import { existsSync } from "node:fs";

import { CLEAR, INK, MIST, SAGE, SHADE, createCanvas, findOrphans, getPixel, setPixel } from "./draw.mjs";
import { halftoneCanvas } from "./halftone.mjs";
import { readPng } from "./png.mjs";
import { RING_RADII } from "./sheets/rings.mjs";

/**
 * Grooves between the lead-in and the last groove, one per groove pose and one
 * per ring radius of the `rings` sheet (58 down to 26 in whole steps, G3 D2: the
 * 12 equal steps it had before left the stylus up to 1.45 px off a ring).
 */
export const GROOVE_COUNT = 33;

/** How far outside the label's edge the stylus rests in the runout groove, in pixels. */
export const RUNOUT_CLEARANCE = 2.5;

/** Where the masters live: organic art drawn by hand, from which the generators make their sheets. */
const MASTERS = new URL("../../../design/art/retouched/", import.meta.url);

/** The master image `<name>.png` (`target-light-off`, `target-light-on`), in the palette. */
export function readMaster(name) {
  const file = new URL(`${name}.png`, MASTERS);
  if (!existsSync(file)) throw new Error(`the master ${name}.png is missing from design/art/retouched/`);
  return readPng(file);
}

const DEGREES = 180 / Math.PI;

/**
 * The radius of each groove: one per whole radius from the lead-in (58) to the
 * last groove (26), the band the `rings` sheet uses, so that the stylus at
 * progress p is over the ring that a track boundary at p has.
 */
export function grooveRadii() {
  const [outer, inner] = [RING_RADII.at(-1), RING_RADII[0]];
  return Array.from({ length: GROOVE_COUNT }, (_, i) => outer - (i * (outer - inner)) / (GROOVE_COUNT - 1));
}

/** Angles are kept to a hundredth of a degree, far finer than a pixel of the arm's length can show. */
const hundredth = (degrees) => Math.round(degrees * 100) / 100 || 0;

// ---------------------------------------------------------------------------
// The arm from geometry (G2 round 1, design.md "Amendment: Tonearm from
// geometry"). Every pose is drawn from the parts: nothing is rotated.
//
// Arm coordinates: the origin is the pivot, `s` runs along the arm from the
// pivot toward the stylus and `n` across it, positive toward the right when
// the arm points straight down. Lengths are in art pixels.

/**
 * The fixed screen light, normalised: upper left and above, so it does not turn with the arm.
 * @type {readonly [number, number, number]}
 */
export const LIGHT = (() => {
  const [x, y, z] = [-0.55, -0.6, 0.58];
  const length = Math.hypot(x, y, z);
  return /** @type {const} */ ([x / length, y / length, z / length]);
})();

/** Above this `L . N` a cylinder is mist, above the next one sage, else shade. */
const MIST_FROM = 0.66;
const SAGE_FROM = 0.3;
/** Polished metal (the counterweight): a mist stripe of this half-width (in `t`) round the peak of `L . N`, sage above this `L . N`, else shade. */
const GLOSS = { sageFrom: 0.42, halfWidth: 0.22 };
/**
 * The tone of a cylinder at offset `t` (-1 to 1) across its width. `across` is
 * the unit screen vector from one edge to the other, so the normal is
 * (across * t, sqrt(1 - t^2)) and the light stays fixed while the arm turns.
 * @param {number} t
 * @param {readonly number[]} across
 */
export function cylinderTone(t, [ax = 0, ay = 0]) {
  const lit = LIGHT[0] * ax * t + LIGHT[1] * ay * t + LIGHT[2] * Math.sqrt(1 - t * t);
  return lit > MIST_FROM ? MIST : lit > SAGE_FROM ? SAGE : SHADE;
}

/**
 * The tone of a polished cylinder at offset `t` across its width: a mist
 * stripe of fixed width where `L . N` peaks (it follows the light, so it shows
 * at every pose), sage on the lit body and shade on the dark side.
 * @param {number} t
 * @param {readonly number[]} across
 */
export function glossTone(t, [ax = 0, ay = 0]) {
  const toward = LIGHT[0] * ax + LIGHT[1] * ay;
  const peak = toward / Math.hypot(toward, LIGHT[2]);
  if (Math.abs(t - peak) < GLOSS.halfWidth) return MIST;
  return toward * t + LIGHT[2] * Math.sqrt(1 - t * t) > GLOSS.sageFrom ? SAGE : SHADE;
}

/** Where the tube's gentle bend starts (about 61% of the way from the pivot to the collar) and how fast it curves. */
const BEND = { from: 47, drift: 0.05, curve: 0.0145 };

/**
 * The tube's centre line n(s): nearly straight with a slight drift, then one
 * gentle bend toward the record (a "J"), as on the manual's figure. The two
 * pieces meet with the same value and the same slope at `BEND.from`.
 */
export const tubeCentre = (s) => {
  if (s < BEND.from) return BEND.drift * (s - 6);
  const past = s - BEND.from;
  return BEND.drift * (BEND.from - 6) + BEND.drift * past - BEND.curve * past ** 2;
};

/** The angle, in radians, between the tube's centre line at `s` and the arm's axis, toward the record. */
const tubeAngle = (s) => {
  const slope = s < BEND.from ? BEND.drift : BEND.drift - 2 * BEND.curve * (s - BEND.from);
  return Math.atan(-slope);
};

const TUBE_RADIUS = 1.3;
const TUBE_FROM = 4;
/**
 * Where the plain collar starts and ends along the arm: the tube runs up to it.
 * @type {readonly [number, number]}
 */
export const COLLAR = [74, 79];
const COLLAR_RADIUS = 2.1;

/**
 * The yoke bracket turns with the arm and crosses the pivot diagonally, 62
 * degrees from the arm's axis toward its right: on an arm that points down it
 * runs from the upper left to the lower right, long on the upper left.
 */
export const YOKE_ANGLE = (62 * Math.PI) / 180;
const YOKE = { back: 9, front: 4, halfWidth: 1.4 };
const [YOKE_COS, YOKE_SIN] = [Math.cos(YOKE_ANGLE), Math.sin(YOKE_ANGLE)];

const CAP = { radius: 3.0, ring: 2.2, screw: 1.0 };
const STEM = { from: -8, to: -3, halfWidth: 1.6 };
/** The counterweight: a polished cylinder with rounded ends, a dark rear band and a dark front ring set off by 1 px ink grooves. */
const WEIGHT = { from: -21, to: -8, halfWidth: 7, round: 3, rearBandTo: -18.5, grooves: [-18, -11], grooveHalf: 0.5 };
const FRONT_RING_FROM = -10.5;

/**
 * The headshell end (G2 round 2): five sections in headshell coordinates, `u`
 * along the end from the back of the connector (the end of the collar) and `w`
 * across it, positive toward the outer side, away from the record. The end is
 * angled `phi` toward the record: the tube's own direction at the collar (no
 * elbow) plus a small offset angle, the real headshell's. (`s0`, `n0`) is the
 * back of the neck, on the tube's centre line at the collar.
 */
export const HEADSHELL = (() => {
  const OFFSET_ANGLE = (3 * Math.PI) / 180;
  return { phi: tubeAngle(COLLAR[1]) + OFFSET_ANGLE, s0: COLLAR[1], n0: tubeCentre(COLLAR[1]) };
})();
const [HEAD_SIN, HEAD_COS] = [Math.sin(HEADSHELL.phi), Math.cos(HEADSHELL.phi)];

/** The sections of the end, from the tube to the tip: where each lies in `u` and its half-width. */
const NECK = { from: 0, to: 2, halfWidth: 1.6 };
const PLATE = { from: 2, to: 15, halfWidth: 3.2 };
const CARTRIDGE = { from: 16, to: 19, halfWidth: 2.1 };
const GUARD = { from: 20, to: 21.5, halfWidth: 1.1 };
/** The 1 px ink seams (inside the outline) that set the plate, the cartridge and the guard apart, each as wide as the section behind it. */
const SEAMS = [
  { from: 15, to: 16, halfWidth: PLATE.halfWidth },
  { from: 19, to: 20, halfWidth: CARTRIDGE.halfWidth },
];
/** Three 1 px ink holes drilled in the plate on the axis, at these `u`; each is a small square (`half` either way) so it is 1 or 2 pixels at any angle. */
const HOLES = { at: [5, 8, 11], half: 0.75 };
/** The needle is placed as two pixels, at these `u` on the axis, so it is 1 px wide at any angle. */
const NEEDLE = [22, 23];
/** The finger lift: a slim lever (a 1 px core) from the front of the plate's outer side, angled forward and out (about 50 degrees from the axis), in headshell coordinates (along, across). */
const LIFT = { start: [9, 3.2], tip: [12.5, 9], halfWidth: 0.62 };

/** A point on the headshell's axis at `u`, in arm coordinates. */
const onAxis = (u) => ({ s: HEADSHELL.s0 + u * HEAD_COS, n: HEADSHELL.n0 - u * HEAD_SIN });

/** The stylus: the needle's tip, on the headshell axis. */
export const STYLUS = onAxis(NEEDLE[1]);

/**
 * Where the lift (G3 round 2, R2-D12) stops growing along the arm: the smallest
 * `s` of the headshell, which is the back corner of its neck. The end is angled
 * about 44 degrees to the arm's axis, so its back lies a little before the
 * collar's end (`COLLAR[1]`), and every headshell pixel is lifted by exactly 1.
 */
const LIFT_TO = Math.min(
  ...[NECK, PLATE, CARTRIDGE, GUARD].flatMap(({ from, halfWidth }) => [-halfWidth, halfWidth].map((w) => HEADSHELL.s0 + from * HEAD_COS + w * HEAD_SIN)),
);
/**
 * Where the lift starts to grow along the arm: past the pivot cap and the front
 * of the yoke (both end by s = 3.3) and the 1.42 px that a pixel is moved by, so
 * that the pivot, the yoke, the stem and the counterweight never move at all.
 */
const LIFT_FROM = 5;

/**
 * How far, in pixels along (1, 1) (toward the lower right, the way the shadow
 * falls), the arm is lifted at `s` along it: nothing up to `LIFT_FROM`, then
 * growing linearly with `s` to exactly 1 at the back of the headshell and from
 * there to the needle. The arm is a lever about its pivot, so the lift grows
 * with the distance from it.
 * @param {number} s
 */
export function liftOffset(s) {
  return Math.min(1, Math.max(0, (s - LIFT_FROM) / (LIFT_TO - LIFT_FROM)));
}

const cylinder = (part, t, extra) => ({ part, kind: "cylinder", t, ...extra });
const flat = (part, tone, extra) => ({ part, kind: "flat", tone, ...extra });

/** The distance from (x, y) to the segment between two points. */
function distanceToSegment(x, y, [ax, ay], [bx, by]) {
  const [dx, dy] = [bx - ax, by - ay];
  const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(x - ax - t * dx, y - ay - t * dy);
}

const within = ({ from, to, halfWidth }, u, w) => u >= from && u <= to && Math.abs(w) <= halfWidth;

/** The headshell end at (`s`, `n`), or null outside it. The needle is not sampled: see `needlePixels`. */
function headshell(s, n) {
  const [ds, dn] = [s - HEADSHELL.s0, n - HEADSHELL.n0];
  const [u, w] = [ds * HEAD_COS - dn * HEAD_SIN, ds * HEAD_SIN + dn * HEAD_COS];
  if (within(GUARD, u, w)) return flat("guard", SHADE);
  if (SEAMS.some((seam) => u >= seam.from && u < seam.to && Math.abs(w) <= seam.halfWidth)) return flat("seam", INK);
  if (within(CARTRIDGE, u, w)) return flat("cartridge", SAGE, { lit: true, edge: MIST });
  if (within(PLATE, u, w)) {
    const drilled = Math.abs(w) < HOLES.half && HOLES.at.some((at) => Math.abs(u - at) < HOLES.half);
    return drilled ? flat("hole", INK) : flat("plate", SHADE, { lit: true });
  }
  if (within(NECK, u, w)) return cylinder("neck", w / NECK.halfWidth, { axis: [HEAD_SIN, HEAD_COS], bright: true });
  // The finger lever: outside the plate on its outer (+w) side, away from the record.
  if (w > PLATE.halfWidth && distanceToSegment(u, w, LIFT.start, LIFT.tip) <= LIFT.halfWidth) return flat("lift", MIST);
  return null;
}

/**
 * What the arm is made of at (`s`, `n`), or null where there is nothing.
 * Parts earlier in the list lie over the ones after them. A cylinder carries
 * its offset `t` across its width (-1 to 1); a flat part carries its tone.
 */
export function sample(s, n) {
  const onHead = headshell(s, n);
  if (onHead) return onHead;
  const offTube = n - tubeCentre(s);
  if (s >= COLLAR[0] && s <= COLLAR[1] && Math.abs(offTube) <= COLLAR_RADIUS) {
    return cylinder("collar", offTube / COLLAR_RADIUS, { band: "collar" });
  }
  if (s >= TUBE_FROM && s <= COLLAR[0] && Math.abs(offTube) <= TUBE_RADIUS) {
    return cylinder("tube", offTube / TUBE_RADIUS);
  }
  const radius = Math.hypot(s, n);
  if (radius <= CAP.radius) {
    if (radius < CAP.screw) return flat("cap-screw", INK);
    return radius < CAP.ring ? flat("pivot-cap", MIST) : flat("cap-rim", SHADE);
  }
  // The bracket is a capsule round its axis; `across` is its own offset, so it is lit by its own direction.
  const [alongYoke, acrossYoke] = [s * YOKE_COS + n * YOKE_SIN, -s * YOKE_SIN + n * YOKE_COS];
  const reach = Math.max(-YOKE.back, Math.min(YOKE.front, alongYoke));
  if (Math.hypot(alongYoke - reach, acrossYoke) <= YOKE.halfWidth) {
    return cylinder("yoke", acrossYoke / YOKE.halfWidth, { axis: [-YOKE_SIN, YOKE_COS], bright: true });
  }
  if (s >= STEM.from && s <= STEM.to && Math.abs(n) <= STEM.halfWidth) return cylinder("stem", n / STEM.halfWidth);
  return counterweight(s, n);
}

/** The counterweight at (`s`, `n`), or null: rounded ends, grooves and bands. */
function counterweight(s, n) {
  if (s < WEIGHT.from || s > WEIGHT.to || Math.abs(n) > WEIGHT.halfWidth) return null;
  const corner = Math.min(s - WEIGHT.from, WEIGHT.to - s) + (WEIGHT.halfWidth - Math.abs(n));
  if (corner < WEIGHT.round) return null;
  if (WEIGHT.grooves.some((at) => Math.abs(s - at) <= WEIGHT.grooveHalf)) return flat("weight-groove", INK);
  const band = s < WEIGHT.rearBandTo ? "rear" : s > FRONT_RING_FROM ? "front" : null;
  return cylinder("counterweight", n / WEIGHT.halfWidth, { glossy: true, band });
}

// ---------------------------------------------------------------------------
// One pose, drawn pixel by pixel. For every pixel the inverse rotation maps
// its centre into arm coordinates and `sample` says what is there, so the arm
// is complete at any angle: nothing is rotated, nothing is lost.

/** How far from the pivot pixel the search for arm pixels runs: the arm is about 100 px long. */
const REACH = 112;
const SIDE = 2 * REACH + 1;
const NEIGHBOURS = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

/** The tone one step darker: the bands of the counterweight and the collar. */
const darker = (tone) => (tone === MIST ? SAGE : SHADE);
/** The tone one step lighter: bright metal. */
const lighter = (tone) => (tone === SHADE ? SAGE : MIST);

const cellCache = new Map();

/**
 * The two pixels of the needle at a pose, as offsets from the pivot pixel: the
 * one the tip rounds to and its 4-neighbour nearest to the point one pixel
 * behind the tip on the axis. A domino is one pixel wide at every angle,
 * which sampling a 1 px wide line is not.
 * @returns {Array<{ x: number, y: number }>}
 */
export function needlePixels(degrees) {
  const turn = (degrees * Math.PI) / 180;
  const [sin, cos] = [Math.sin(turn), Math.cos(turn)];
  const screen = ({ s, n }) => ({ x: -sin * s + cos * n, y: cos * s + sin * n });
  const [tail, tipAt] = [screen(onAxis(NEEDLE[0])), screen(STYLUS)];
  const tip = { x: Math.round(tipAt.x), y: Math.round(tipAt.y) };
  const behind = NEIGHBOURS.map(([dx, dy]) => ({ x: tip.x + dx, y: tip.y + dy })).reduce((best, next) =>
    Math.hypot(next.x - tail.x, next.y - tail.y) < Math.hypot(best.x - tail.x, best.y - tail.y) ? next : best,
  );
  return [behind, tip];
}

/**
 * The pixels of the arm turned `degrees` clockwise on screen, as offsets from
 * the pivot pixel: first the body (with its tone), then the one pixel ink
 * outline, every empty pixel 4-adjacent to the body.
 *
 * `lift` is 0 for the seated arm and 1 for the lifted one (R2-D12): the
 * headshell end rises 1 px toward the light (up and to the left) with the pivot
 * fixed. It is drawn from the geometry, not shifted: a pixel is looked up where
 * `liftOffset` has moved it to, before `sample`, so the tube's offset grows
 * smoothly from 0 to 1 and the outline, the shading and the half-tone run
 * unchanged on the lifted shape.
 *
 * The needle is two pixels placed by `needlePixels`, not sampled; lifted, they
 * move with the headshell by exactly (-1, -1).
 * @param {number} degrees
 * @param {0 | 1} [lift]
 * @returns {Array<{ x: number, y: number, tone: number, part: string, outline?: boolean }>}
 */
export function armCells(degrees, lift = 0) {
  if (lift !== 0 && lift !== 1) throw new RangeError(`the lift is 0 (seated) or 1 (lifted), not ${lift}`);
  const cacheKey = `${degrees}:${lift}`;
  const cached = cellCache.get(cacheKey);
  if (cached) return cached;
  const turn = (degrees * Math.PI) / 180;
  const [along, across] = [[-Math.sin(turn), Math.cos(turn)], [Math.cos(turn), Math.sin(turn)]];
  const index = (x, y) => (y + REACH) * SIDE + x + REACH;

  const body = new Map();
  for (let y = -REACH; y <= REACH; y++) {
    for (let x = -REACH; x <= REACH; x++) {
      // The pixel is looked up where the lift has moved it to: how far depends on where it is lifted to, one pixel down and right.
      const moved = lift === 0 ? 0 : liftOffset((x + 1) * along[0] + (y + 1) * along[1]);
      const [at, down] = [x + moved, y + moved];
      const material = sample(at * along[0] + down * along[1], at * across[0] + down * across[1]);
      if (material) body.set(index(x, y), { x, y, material });
    }
  }
  for (const pixel of needlePixels(degrees)) {
    const [x, y] = [pixel.x - lift, pixel.y - lift];
    body.set(index(x, y), { x, y, material: { part: "needle", kind: "flat", tone: MIST } });
  }
  const inside = (x, y) => body.has(index(x, y));

  const cells = [];
  for (const { x, y, material } of body.values()) {
    let tone = material.tone;
    if (material.kind === "cylinder") {
      // The offset runs along the part's own axis (arm coordinates), which the turn carries to the screen.
      const [as, an] = material.axis ?? [0, 1];
      const screen = [as * along[0] + an * across[0], as * along[1] + an * across[1]];
      tone = (material.glossy ? glossTone : cylinderTone)(material.t, screen);
      if (material.bright) tone = lighter(tone);
      if (material.band) tone = darker(tone);
    } else if (material.lit && !(inside(x - 1, y) && inside(x, y - 1))) {
      tone = material.edge ?? SAGE;
    }
    cells.push({ x, y, tone, part: material.part });
  }

  const edge = new Map();
  for (const { x, y } of body.values()) {
    for (const [dx, dy] of NEIGHBOURS) {
      if (!inside(x + dx, y + dy)) edge.set(index(x + dx, y + dy), { x: x + dx, y: y + dy });
    }
  }
  for (const { x, y } of edge.values()) cells.push({ x, y, tone: INK, part: "outline", outline: true });

  cellCache.set(cacheKey, cells);
  return cells;
}

/** @typedef {{ w: number, h: number, anchor: { x: number, y: number } }} ArmFrame */

/**
 * A pose on a clear canvas the size of `frame`, the pivot pixel on its anchor.
 * @param {number} degrees
 * @param {ArmFrame} frame
 * @param {0 | 1} [lift] 0 seated, 1 lifted (see `armCells`)
 */
export function armCanvas(degrees, { w, h, anchor }, lift = 0) {
  const canvas = createCanvas(w, h);
  for (const cell of armCells(degrees, lift)) {
    const [x, y] = [anchor.x + cell.x, anchor.y + cell.y];
    if (x < 0 || y < 0 || x >= w || y >= h) {
      throw new Error(`the ${w} x ${h} frame does not hold the arm at ${degrees} degrees (pixel ${x}, ${y})`);
    }
    setPixel(canvas, x, y, cell.tone);
  }
  return canvas;
}

/**
 * Repaints every pixel of a tone that has no neighbour of its own tone (a
 * broken one pixel band, as on a nearly straight tube) with the tone of its
 * first non-ink neighbour: left, above, right, below. Ink and clear pixels
 * never change, so the silhouette and the outline stay as drawn. The pixels in
 * `keep` (the needle) never change either, whatever their neighbours.
 * @param {Set<number>} keep indices (`y * width + x`) of the pixels to leave alone
 */
function closeOrphans(canvas, keep) {
  const NEXT = [[-1, 0], [0, -1], [1, 0], [0, 1]];
  for (const tone of [SAGE, MIST, SHADE]) {
    for (const [x, y] of findOrphans(canvas, tone)) {
      if (keep.has(y * canvas.width + x)) continue;
      for (const [dx, dy] of NEXT) {
        const near = getPixel(canvas, x + dx, y + dy);
        if (near !== CLEAR && near !== INK) {
          setPixel(canvas, x, y, near);
          break;
        }
      }
    }
  }
  return canvas;
}

/** The indices (`y * width + x`) in the frame of the pixels of the arm's parts called `parts`. */
function frameIndices(degrees, { w, anchor }, parts, lift) {
  return new Set(
    armCells(degrees, lift)
      .filter((cell) => parts.includes(cell.part))
      .map((cell) => (anchor.y + cell.y) * w + anchor.x + cell.x),
  );
}

/**
 * The finished frame of a pose: the drawn arm with the half-tone pass on the
 * counterweight alone (its wide sage and shade boundaries become the project
 * checker; the tube, the collar and the headshell keep solid bands), and no
 * orphan pixels left, except the needle's.
 * @param {number} degrees
 * @param {ArmFrame} frame
 * @param {0 | 1} [lift] 0 seated, 1 lifted (see `armCells`)
 */
export const renderArm = (degrees, frame, lift = 0) =>
  closeOrphans(
    halftoneCanvas(armCanvas(degrees, frame, lift), { only: frameIndices(degrees, frame, ["counterweight"], lift) }),
    frameIndices(degrees, frame, ["needle"], lift),
  );

// ---------------------------------------------------------------------------
// The poses: which angles the arm takes, and the frame that holds them all.
//
// Everything is measured from the pivot pixel (the layout's `armPivot`), whose
// centre is the arm's pivot; the spindle is the layout's `spindle` pixel, so
// both are pixel centres and the stylus radius is a distance between pixels.

/** Where the stylus is after turning `degrees` clockwise on screen, as an offset from the pivot pixel. */
export function stylusOffset(degrees) {
  const [sin, cos] = [Math.sin(degrees / DEGREES), Math.cos(degrees / DEGREES)];
  return { x: -sin * STYLUS.s + cos * STYLUS.n, y: cos * STYLUS.s + sin * STYLUS.n };
}

/** The spindle as an offset from the pivot pixel. */
const spindleOffset = ({ anchors }) => ({
  x: anchors.spindle.x - anchors.armPivot.x,
  y: anchors.spindle.y - anchors.armPivot.y,
});

const stylusRadius = (layout, degrees) => {
  const [stylus, spindle] = [stylusOffset(degrees), spindleOffset(layout)];
  return Math.hypot(stylus.x - spindle.x, stylus.y - spindle.y);
};

/** The turn from where the search starts: the arm swings toward the record from here. */
const SEARCH_FROM = 0;
const SEARCH_TO = 90;
const SEARCH_STEP = 0.25;
const BISECTIONS = 60;

/**
 * The angle, in degrees clockwise on screen, at which the stylus is `radius`
 * pixels from the spindle: the first crossing met turning from the rest
 * toward the record. A scan finds the step that crosses it and bisection
 * narrows that step.
 */
export function stylusAngle(layout, radius) {
  const past = (degrees) => stylusRadius(layout, degrees) <= radius;
  let low = SEARCH_FROM;
  if (past(low)) throw new Error(`the arm cannot reach ${radius} px from the spindle`);
  let high = low;
  while (!past(high)) {
    low = high;
    high += SEARCH_STEP;
    if (high > SEARCH_TO) throw new Error(`the arm cannot reach ${radius} px from the spindle`);
  }
  for (let i = 0; i < BISECTIONS; i++) {
    const middle = (low + high) / 2;
    if (past(middle)) high = middle;
    else low = middle;
  }
  return (low + high) / 2;
}

/** Parts of the headshell, which must keep clear of the platter at rest. */
const HEADSHELL_PARTS = new Set(["neck", "plate", "hole", "lift", "seam", "cartridge", "guard", "needle"]);
/** Air between the platter and the headshell at rest, in pixels. */
const REST_AIR = 3;
const REST_STEP = 0.5;
const REST_LIMIT = -45;
/** The most the arm may turn between two neighbouring poses while it swings. */
const SWING_STEP = 5;

/** The leftmost device pixel of the headshell at a pose. */
const headshellLeft = (layout, degrees) =>
  Math.min(
    ...armCells(degrees)
      .filter((cell) => HEADSHELL_PARTS.has(cell.part))
      .map((cell) => layout.anchors.armPivot.x + cell.x),
  );

/** The smallest turn away from the record, in half degrees, that keeps the headshell clear of the platter. */
function restAngle(layout) {
  const { platter } = layout.layers;
  const clear = platter.x + platter.w + REST_AIR;
  for (let degrees = 0; degrees >= REST_LIMIT; degrees -= REST_STEP) {
    if (headshellLeft(layout, degrees) >= clear) return degrees || 0;
  }
  throw new Error(`the headshell cannot clear the platter within ${-REST_LIMIT} degrees`);
}

/**
 * The poses of the arm, in degrees. Sheet order: the 33 grooves from the
 * lead-in inward (groove i on radius 58 - i), the runout (the stylus just
 * outside the label), the rest, then the swing poses from the rest toward the
 * record: 33 + 1 + 1 + m frames.
 */
export function armPoses(layout) {
  const groove = grooveRadii().map((radius) => hundredth(stylusAngle(layout, radius)));
  const runout = hundredth(stylusAngle(layout, layout.layers.label.w / 2 + RUNOUT_CLEARANCE));
  const rest = restAngle(layout);
  const span = groove[0] - rest;
  const count = Math.ceil(span / SWING_STEP) - 1;
  const swing = Array.from({ length: count }, (_, i) => hundredth(rest + ((i + 1) * span) / (count + 1)));
  return { groove, runout, rest, swing, all: [...groove, runout, rest, ...swing] };
}

const frames = new Map();

/**
 * The frame every pose is drawn in: the swept bounds of all of them with
 * their outline, the same size and the same anchor (the pivot pixel) for
 * puts the half-tone checker on the lattice of the whole
 * puts the half-tone checker and the knurl on the lattice of the whole
 * device when the UI places the frame by its anchor.
 */
export function poseFrame(layout) {
  const key = JSON.stringify([layout.anchors, layout.layers.platter, layout.layers.label]);
  if (!frames.has(key)) frames.set(key, measureFrame(layout));
  return frames.get(key);
}

function measureFrame(layout) {
  const box = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  const { groove, all } = armPoses(layout);
  // The lifted frames exist at the groove poses only (R2-D12): the frame holds them too.
  const drawn = [...all.map((degrees) => [degrees, 0]), ...groove.map((degrees) => [degrees, 1])];
  for (const [degrees, lift] of drawn) {
    for (const { x, y } of armCells(degrees, lift)) {
      box.minX = Math.min(box.minX, x);
      box.maxX = Math.max(box.maxX, x);
      box.minY = Math.min(box.minY, y);
      box.maxY = Math.max(box.maxY, y);
    }
  }
  const anchor = { x: -box.minX, y: -box.minY };
  let w = box.maxX - box.minX + 1;
  const { x, y } = layout.anchors.armPivot;
  if ((anchor.x + anchor.y + x + y) % 2 !== 0) {
    anchor.x += 1;
    w += 1;
  }
  return { w, h: box.maxY - box.minY + 1, anchor };
}
