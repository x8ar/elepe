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
