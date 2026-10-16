// The tonearm master and its geometry: which angle the arm must turn to for
// its stylus to sit over a given groove of the record.
//
// The master (`design/art/retouched/arm-master.png`) is the arm at rest, the
// counterweight up and the headshell straight down, drawn once. Every other
// pose is the master turned about its pivot (see rotsprite.mjs). The turn is
// clockwise on screen, which swings the stylus from the arm base on the right
// toward the record on the left.
//
// Coordinates here are pixel-centre coordinates, like `layout.json`: the
// middle of pixel (3, 4) is (3, 4). The master's pivot sits between its
// columns 15 and 16, so it is (15.5, 23).
import { existsSync } from "node:fs";

import { INK, MIST, SAGE, SHADE, createCanvas, setPixel } from "./draw.mjs";
import { halftoneCanvas } from "./halftone.mjs";
import { readPng } from "./png.mjs";
import { RING_RADII } from "./sheets/rings.mjs";

/** The master's size in pixels, its pivot and the stylus under its headshell. */
export const MASTER = {
  width: 31,
  height: 125,
  pivot: { x: 15.5, y: 23 },
  stylus: { x: 11, y: 118 },
};

/**
 * The master pixel that lands on the `armPivot` anchor of the layout. A pixel
 * grid cannot centre an arm of even width on a pixel, so the arm's real pivot
 * ends up half a pixel to the left of the anchor.
 */
export const ANCHOR_PIXEL = { x: 16, y: 23 };

/** Grooves between the lead-in and the last groove, one per step of the arm-down sheet. */
export const GROOVE_COUNT = 12;

/** How far outside the label's edge the stylus rests in the runout groove, in pixels. */
export const RUNOUT_CLEARANCE = 2.5;

/** Where the masters live: organic art drawn by hand, from which the generators make their sheets. */
const MASTERS = new URL("../../../design/art/retouched/", import.meta.url);

/** The master image `<name>.png` (`arm-master`, `target-light-off`, `target-light-on`), in the palette. */
export function readMaster(name) {
  const file = new URL(`${name}.png`, MASTERS);
  if (!existsSync(file)) throw new Error(`the master ${name}.png is missing from design/art/retouched/`);
  return readPng(file);
}

const DEGREES = 180 / Math.PI;

/** The angle of a vector in degrees, clockwise on screen from straight down. */
const clockwiseFromDown = ({ x, y }) => Math.atan2(-x, y) * DEGREES;

const between = (to, from) => ({ x: to.x - from.x, y: to.y - from.y });

/**
 * The pivot, the spindle and the stylus at rest, in the world of the layout.
 * The master is placed so that `ANCHOR_PIXEL` is on the `armPivot` anchor.
 */
export function armGeometry({ anchors }) {
  const place = (point) => ({
    x: anchors.armPivot.x + point.x - ANCHOR_PIXEL.x,
    y: anchors.armPivot.y + point.y - ANCHOR_PIXEL.y,
  });
  return { pivot: place(MASTER.pivot), spindle: anchors.spindle, stylus: place(MASTER.stylus) };
}

/**
 * The angle, in degrees clockwise from the rest pose, at which the stylus is
 * `radius` pixels from the spindle.
 *
 * The stylus stays `length` from the pivot, and the pivot is `reach` from the
 * spindle, so the triangle pivot, spindle, stylus has three known sides and the
 * law of cosines gives the angle at the pivot between the spindle and the
 * stylus. Of the two poses that give it, the arm reaches the one on the rest
 * side of the line from the pivot to the spindle first.
 */
export function angleForRadius({ pivot, spindle, stylus }, radius) {
  const [toSpindle, toStylus] = [between(spindle, pivot), between(stylus, pivot)];
  const [reach, length] = [Math.hypot(toSpindle.x, toSpindle.y), Math.hypot(toStylus.x, toStylus.y)];
  const cosine = (reach ** 2 + length ** 2 - radius ** 2) / (2 * reach * length);
  if (Math.abs(cosine) > 1) {
    throw new Error(`the arm cannot reach ${radius} px from the spindle`);
  }
  return clockwiseFromDown(toSpindle) - Math.acos(cosine) * DEGREES - clockwiseFromDown(toStylus);
}

/**
 * The radius of each groove: equal steps from the lead-in to the last groove,
 * the band the `rings` sheet uses, so that the stylus at progress p is over
 * the ring that a track boundary at p has.
 */
export function grooveRadii() {
  const [outer, inner] = [RING_RADII.at(-1), RING_RADII[0]];
  return Array.from({ length: GROOVE_COUNT }, (_, i) => outer - (i * (outer - inner)) / (GROOVE_COUNT - 1));
}

/** Angles are kept to a hundredth of a degree, far finer than a pixel of the arm's length can show. */
const hundredth = (degrees) => Math.round(degrees * 100) / 100;

/**
 * The poses of the arm: the angle of each of the 12 grooves from the lead-in
 * inward, the runout (the stylus just outside the label) and the rest (the
 * master as drawn, 0 degrees).
 */
export function armAngles(layout) {
  const geometry = armGeometry(layout);
  const angle = (radius) => hundredth(angleForRadius(geometry, radius));
  return {
    groove: grooveRadii().map(angle),
    runout: angle(layout.layers.label.w / 2 + RUNOUT_CLEARANCE),
    rest: 0,
  };
}

/** The angles of the `arm-down` sheet: the grooves, then the runout. */
export function armDownAngles(layout) {
  const { groove, runout } = armAngles(layout);
  return [...groove, runout];
}

/** The angles of the `arm-up` sheet: the same, then the rest. */
export function armUpAngles(layout) {
  return [...armDownAngles(layout), armAngles(layout).rest];
}

// ---------------------------------------------------------------------------
// The arm from geometry (G2 round 1, design.md "Amendment: Tonearm from
// geometry"). Nothing below reads the master: every pose is drawn from the
// parts, and the master readers above stay only until the rotsprite arm is
// retired.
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

/** The tube's centre line n(s): nearly straight with a slight drift, then one bend toward the record (a "J"). */
export const tubeCentre = (s) => (s < 52 ? 0.05 * (s - 6) : 2.3 - 0.034 * (s - 52) ** 2);

const TUBE_RADIUS = 2.6;
const TUBE_FROM = 4;
/**
 * Where the knurled collar starts and ends along the arm.
 * @type {readonly [number, number]}
 */
export const COLLAR = [70, 75];
const COLLAR_RADIUS = 3.4;

/** The yoke bar turns with the arm, at this angle to it. */
export const YOKE_ANGLE = (-38 * Math.PI) / 180;
const YOKE = { halfLength: 7, halfWidth: 1.9 };
const [YOKE_SIN, YOKE_COS] = [Math.sin(YOKE_ANGLE), Math.cos(YOKE_ANGLE)];

const CAP_RADIUS = 3.6;
const CAP_SCREW_RADIUS = 1.3;
const STEM = { from: -8, to: -3, halfWidth: 2.2 };
const WEIGHT = { from: -21, to: -8, halfWidth: 7.5, rearBandTo: -18, frontRingFrom: -10.5 };

/**
 * The headshell: a long plate angled `phi` toward the record from the end of the
 * collar, so its back end meets the tube there. (`s0`, `n0`) is its centre.
 */
export const HEADSHELL = (() => {
  const [phi, halfLength, halfWidth] = [(24 * Math.PI) / 180, 12, 4.2];
  return {
    phi,
    halfLength,
    halfWidth,
    s0: COLLAR[1] + halfLength * Math.cos(phi),
    n0: tubeCentre(COLLAR[1]) - halfLength * Math.sin(phi),
  };
})();
const [HEAD_SIN, HEAD_COS] = [Math.sin(HEADSHELL.phi), Math.cos(HEADSHELL.phi)];
const HOLES = { at: [-6.5, -1.5, 3.5], radius: 1.55 };
const SCREWS = { from: 8.5, nearAxis: 1.2, farAxis: 2.6 };
const LIFT = { from: 3, to: 11, reach: 6, slope: 0.65, halfWidth: 0.75 };

/** The stylus: on the headshell axis, three quarters of the half-length from its centre toward the front. */
export const STYLUS = {
  s: HEADSHELL.s0 + 0.75 * HEADSHELL.halfLength * HEAD_COS,
  n: HEADSHELL.n0 - 0.75 * HEADSHELL.halfLength * HEAD_SIN,
};

const cylinder = (part, t, extra) => ({ part, kind: "cylinder", t, ...extra });
const flat = (part, tone, extra) => ({ part, kind: "flat", tone, ...extra });

/** The headshell at (`along`, `across`) its own axes, or null outside it. */
function headshell(s, n) {
  const [ds, dn] = [s - HEADSHELL.s0, n - HEADSHELL.n0];
  const [along, across] = [ds * HEAD_COS - dn * HEAD_SIN, ds * HEAD_SIN + dn * HEAD_COS];
  if (Math.abs(along) <= HEADSHELL.halfLength && Math.abs(across) <= HEADSHELL.halfWidth) {
    if (HOLES.at.some((centre) => Math.hypot(along - centre, across) < HOLES.radius)) return flat("hole", INK);
    if (along > SCREWS.from && Math.abs(across) > SCREWS.nearAxis && Math.abs(across) < SCREWS.farAxis) {
      return flat("screw", SAGE);
    }
    return flat("head", SHADE, { lit: true });
  }
  // The finger-lift wire: a thin slanted line outside the plate on the record side.
  const reach = -across - HEADSHELL.halfWidth;
  const onWire = Math.abs(reach - (along - LIFT.from) * LIFT.slope) < LIFT.halfWidth;
  if (along > LIFT.from && along < LIFT.to && reach > 0 && reach < LIFT.reach && onWire) return flat("lift", SHADE);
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
    return cylinder("collar", offTube / COLLAR_RADIUS, { knurled: true });
  }
  if (s >= TUBE_FROM && s <= COLLAR[0] && Math.abs(offTube) <= TUBE_RADIUS) {
    return cylinder("tube", offTube / TUBE_RADIUS);
  }
  const radius = Math.hypot(s, n);
  if (radius <= CAP_RADIUS) return radius < CAP_SCREW_RADIUS ? flat("cap-screw", INK) : flat("pivot-cap", MIST);
  const [alongYoke, acrossYoke] = [s * YOKE_SIN + n * YOKE_COS, s * YOKE_COS - n * YOKE_SIN];
  if (Math.abs(acrossYoke) <= YOKE.halfWidth && Math.abs(alongYoke) <= YOKE.halfLength) {
    return cylinder("yoke", acrossYoke / YOKE.halfWidth);
  }
  if (s >= STEM.from && s <= STEM.to && Math.abs(n) <= STEM.halfWidth) return cylinder("stem", n / STEM.halfWidth);
  if (s >= WEIGHT.from && s <= WEIGHT.to && Math.abs(n) <= WEIGHT.halfWidth) {
    return cylinder("counterweight", n / WEIGHT.halfWidth, {
      darker: s < WEIGHT.rearBandTo || s > WEIGHT.frontRingFrom,
    });
  }
  return null;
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

/** The tone one step darker: the bands of the counterweight. */
const darker = (tone) => (tone === MIST ? SAGE : SHADE);

const cellCache = new Map();

/**
 * The pixels of the arm turned `degrees` clockwise on screen, as offsets from
 * the pivot pixel: first the body (with its tone), then the one pixel ink
 * outline, every empty pixel 4-adjacent to the body.
 *
 * The knurled collar carries `knurled`: its odd pixels are one tone darker,
 * which depends on the lattice of the frame, so `armCanvas` applies it.
 * @returns {Array<{ x: number, y: number, tone: number, part: string, outline?: boolean, knurled?: boolean }>}
 */
export function armCells(degrees) {
  const cached = cellCache.get(degrees);
  if (cached) return cached;
  const turn = (degrees * Math.PI) / 180;
  const [along, across] = [[-Math.sin(turn), Math.cos(turn)], [Math.cos(turn), Math.sin(turn)]];
  const index = (x, y) => (y + REACH) * SIDE + x + REACH;

  const body = new Map();
  for (let y = -REACH; y <= REACH; y++) {
    for (let x = -REACH; x <= REACH; x++) {
      const material = sample(x * along[0] + y * along[1], x * across[0] + y * across[1]);
      if (material) body.set(index(x, y), { x, y, material });
    }
  }
  const inside = (x, y) => body.has(index(x, y));

  const cells = [];
  for (const { x, y, material } of body.values()) {
    let tone = material.tone;
    if (material.kind === "cylinder") {
      tone = cylinderTone(material.t, across);
      if (material.darker) tone = darker(tone);
    } else if (material.lit && !(inside(x - 1, y) && inside(x, y - 1))) {
      tone = SAGE;
    }
    cells.push({ x, y, tone, part: material.part, ...(material.knurled && { knurled: true }) });
  }

  const edge = new Map();
  for (const { x, y } of body.values()) {
    for (const [dx, dy] of NEIGHBOURS) {
      if (!inside(x + dx, y + dy)) edge.set(index(x + dx, y + dy), { x: x + dx, y: y + dy });
    }
  }
  for (const { x, y } of edge.values()) cells.push({ x, y, tone: INK, part: "outline", outline: true });

  cellCache.set(degrees, cells);
  return cells;
}

/** @typedef {{ w: number, h: number, anchor: { x: number, y: number } }} ArmFrame */

/**
 * A pose on a clear canvas the size of `frame`, the pivot pixel on its anchor.
 * The knurl is laid on the frame's own (x + y) lattice, which is the
 * device's once the frame's parity matches the layout's `armPivot`.
 * @param {ArmFrame} frame
 */
export function armCanvas(degrees, { w, h, anchor }) {
  const canvas = createCanvas(w, h);
  for (const cell of armCells(degrees)) {
    const [x, y] = [anchor.x + cell.x, anchor.y + cell.y];
    if (x < 0 || y < 0 || x >= w || y >= h) {
      throw new Error(`the ${w} x ${h} frame does not hold the arm at ${degrees} degrees (pixel ${x}, ${y})`);
    }
    setPixel(canvas, x, y, cell.knurled && (x + y) % 2 !== 0 ? darker(cell.tone) : cell.tone);
  }
  return canvas;
}

/**
 * The finished frame of a pose: the drawn arm with the half-tone pass, which
 * turns its wide sage and shade boundaries into the project checker.
 * @param {ArmFrame} frame
 */
export const renderArm = (degrees, frame) => halftoneCanvas(armCanvas(degrees, frame));
