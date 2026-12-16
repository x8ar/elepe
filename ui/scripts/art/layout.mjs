// Reader and validator for design/art/layout.json, the single source of art
// geometry (design.md, "Single source of art geometry"). Generators, the
// mockup and the UI scene all read positions from here.
import { readFileSync } from "node:fs";

import { TONE_NAMES } from "./palette.mjs";
import { SPEAKER_LOUD, SPEAKER_QUIET } from "./sheets/glyphs.mjs";
import { armCells, armPoses, stylusOffset } from "./tonearm.mjs";

const LAYOUT = new URL("../../../design/art/layout.json", import.meta.url);

export const REQUIRED_LAYERS = [
  "chassis",
  "topBar",
  "display",
  "platter",
  "record",
  "label",
  "armBase",
  "cueLever",
  "targetLight",
  "keyStartStop",
  "speedPlate",
  "volume",
  "volumeSlot",
  "bay",
  "sleeveBack",
  "shelf",
  "settings",
];
export const REQUIRED_ANCHORS = ["spindle", "armPivot"];
/** The live-text areas and the layer that holds each one. */
export const TEXT_AREAS = {
  wordmark: "topBar",
  settings: "topBar",
  pin: "topBar",
  minimize: "topBar",
  close: "topBar",
  title: "display",
  line: "display",
  progress: "display",
};
/** Art pixels of air that text keeps to its border, and that neighbours keep between them. */
export const MIN_AIR = 3;

/**
 * The panels over the fader row (the sleeve back and settings) sit on two rects:
 * `sleeveBack` and `settings`. Every one of them ends at or
 * above this art y, so that the fader row under it stays uncovered (G3 F1); the
 * `volume` rect then keeps `MIN_AIR` between them as well. The one exception is
 * `shelf` (R3-7): the full-height panel of the crate, the open sleeve, the history
 * and the gate. It is meant to cover the deck below row 234, so it is not in
 * `PANELS` and is checked only as a rect inside the device.
 */
export const PANEL_BOTTOM = 234;
const PANELS = ["sleeveBack", "settings"];

/** What the sleeve bay must keep clear of (the record and label sit inside the platter). */
const BAY_CLEAR_OF = [
  "topBar",
  "display",
  "platter",
  "armBase",
  "cueLever",
  "targetLight",
  "keyStartStop",
  "speedPlate",
  "volume",
];
/** The Drop/Lift key and the engraved speed plate keep their distance from each other as well. */
const KEYS = ["keyStartStop", "speedPlate"];
/** Air the target light keeps from the arm at rest and while it swings, and the lever from the arm at rest. */
const LIGHT_AIR = 2;
const LEVER_AIR = 1;
/** How far the light's vertical centre may be from the stylus at rest: the light sits beside the head. */
const LIGHT_CENTRE_REACH = 3;
/** How far the cast shadow of the arm (B2, in every state, G3) reaches down and to the right, in pixels. */
const ARM_SHADOW = 2;
/** The parts that must stay clear of the platter and sit inside the chassis. */
const ARM_FITTINGS = ["targetLight", "cueLever"];
/** Round layers: concentric on the spindle, each inside the one before. */
const ROUND = ["platter", "record", "label"];

/** The fader cap sprite: 9 by 13, anchored at its centre pixel; its centre row is the channel's middle row. */
export const CAP = { w: 9, h: 13, anchor: { x: 4, y: 6 } };
/** Pixels of air the cap keeps from the speaker glyphs at the two ends of its travel. */
const CAP_AIR = 1;

const whole = (n) => Number.isInteger(n);
const isRect = (r) => [r?.x, r?.y, r?.w, r?.h].every(whole) && r.w > 0 && r.h > 0;
/** Air between two rectangles: negative when they overlap, 0 when they touch. */
const gap = (a, b) =>
  Math.max(b.x - (a.x + a.w), a.x - (b.x + b.w), b.y - (a.y + a.h), a.y - (b.y + b.h));
/** Air between the inside of a container and a rectangle in it (negative when it sticks out). */
const inset = (outer, inner) =>
  Math.min(
    inner.x - outer.x,
    inner.y - outer.y,
    outer.x + outer.w - (inner.x + inner.w),
    outer.y + outer.h - (inner.y + inner.h),
  );
const contains = (outer, inner) =>
  inner.x >= outer.x &&
  inner.y >= outer.y &&
  inner.x + inner.w <= outer.x + outer.w &&
  inner.y + inner.h <= outer.y + outer.h;

/** The middle pixel of a rectangle with odd width and height. */
export function centreOf({ x, y, w, h }) {
  if (w % 2 === 0 || h % 2 === 0) {
    throw new Error(`centre: ${w}x${h} has no middle pixel (needs odd sizes)`);
  }
  return { x: x + (w - 1) / 2, y: y + (h - 1) / 2 };
}

/**
 * The column of the cap's centre for a volume in percent (clamped and rounded
 * to a whole percent): the slot's first column at 0 and its last at 100, the
 * same rounding as the scale ticks (design.md, "Volume fader").
 */
export function capCentre({ layers }, percent) {
  const v = Math.min(100, Math.max(0, Math.round(percent)));
  const { x, w } = layers.volumeSlot;
  return x + Math.round((v * (w - 1)) / 100);
}

/** The rectangle of the cap at a volume: its centre row is the middle row of the slot. */
export function capRect(layout, percent) {
  const { y } = layout.layers.volumeSlot;
  return { x: capCentre(layout, percent) - CAP.anchor.x, y: y + 1 - CAP.anchor.y, w: CAP.w, h: CAP.h };
}

/** Where the speaker glyphs go: the quiet one at the block's left edge, the loud one right-aligned, both centred on the slot's middle row. */
export function speakerSpots({ layers }) {
  const { volume, volumeSlot } = layers;
  const y = volumeSlot.y + 1 - (SPEAKER_QUIET.length >> 1);
  return { quiet: { x: volume.x, y }, loud: { x: volume.x + volume.w - SPEAKER_LOUD[0].length, y } };
}

/** The problems of the fader: the slot lies inside the block and the cap, at both ends, stays inside it and clear of the glyphs. */
function faderProblems(layout, valid) {
  if (!valid.has("volume") || !valid.has("volumeSlot")) return [];
  const { volume, volumeSlot } = layout.layers;
  if (!contains(volume, volumeSlot)) return ["layer volumeSlot is not inside volume"];
  const { quiet, loud } = speakerSpots(layout);
  const glyphs = [
    { ...quiet, w: SPEAKER_QUIET[0].length, h: SPEAKER_QUIET.length },
    { ...loud, w: SPEAKER_LOUD[0].length, h: SPEAKER_LOUD.length },
  ];
  const errors = [];
  for (const v of [0, 100]) {
    const cap = capRect(layout, v);
    if (!contains(volume, cap)) errors.push(`the fader cap at ${v} leaves volume`);
    if (glyphs.some((glyph) => gap(cap, glyph) < CAP_AIR)) {
      errors.push(`the fader cap at ${v} is closer than ${CAP_AIR} px to a speaker glyph`);
    }
  }
  return errors;
}

/** The problems of the text areas: missing, malformed, too close to their border or to each other. */
function textProblems(text, layers, validLayers) {
  const errors = [];
  const valid = [];
  for (const [name, container] of Object.entries(TEXT_AREAS)) {
    if (!(name in text)) {
      errors.push(`text ${name} is missing`);
    } else if (!isRect(text[name])) {
      errors.push(`text ${name} needs whole x, y and a positive whole w, h`);
    } else if (validLayers.has(container)) {
      valid.push(name);
      if (inset(layers[container], text[name]) < MIN_AIR) {
        errors.push(`text ${name} has less than ${MIN_AIR} px of air inside ${container}`);
      }
    }
  }
  valid.forEach((name, i) => {
    for (const other of valid.slice(i + 1)) {
      if (TEXT_AREAS[name] === TEXT_AREAS[other] && gap(text[name], text[other]) < MIN_AIR) {
        errors.push(`text ${name} is closer than ${MIN_AIR} px to ${other}`);
      }
    }
  });
  return errors;
}

/**
 * The problems with the room round the arm. The target light keeps `LIGHT_AIR`
 * from every pixel of the rest and swing poses (outline included) and of the
 * B2 shadow of those poses (2 px), and its vertical centre stays within
 * `LIGHT_CENTRE_REACH` of the stylus at rest; the cue lever keeps `LEVER_AIR`
 * from the arm at rest (not from its shadow). The grooves lie over the record,
 * far from both.
 */
function armProblems(layout, valid) {
  const { layers, anchors } = layout;
  const { width, height } = layout.size ?? {};
  const anchored = REQUIRED_ANCHORS.every((name) => {
    const { x, y } = anchors?.[name] ?? {};
    return whole(x) && whole(y) && x >= 0 && y >= 0 && x < width && y < height;
  });
  if (!anchored || !["targetLight", "cueLever", "platter", "label"].every((name) => valid.has(name))) return [];
  let poses;
  try {
    poses = armPoses(layout);
  } catch (error) {
    return [`the arm poses cannot be found: ${error.message}`];
  }
  const { x: px, y: py } = anchors.armPivot;
  const pixels = (degrees, shadow) =>
    armCells(degrees).flatMap(({ x, y }) => (shadow ? [[px + x, py + y], [px + x + shadow, py + y + shadow]] : [[px + x, py + y]]));
  const nearest = (rect, list) => Math.min(...list.map(([x, y]) => gap(rect, { x, y, w: 1, h: 1 })));
  const errors = [];
  const moving = [poses.rest, ...poses.swing].flatMap((degrees) => pixels(degrees, ARM_SHADOW));
  if (nearest(layers.targetLight, moving) < LIGHT_AIR) {
    errors.push(`the target light is closer than ${LIGHT_AIR} px to the arm or its shadow at rest or while swinging`);
  }
  const { targetLight } = layers;
  const stylusY = anchors.armPivot.y + stylusOffset(poses.rest).y;
  if (Math.abs(targetLight.y + (targetLight.h - 1) / 2 - stylusY) > LIGHT_CENTRE_REACH) {
    errors.push(`the target light's vertical centre is more than ${LIGHT_CENTRE_REACH} px from the stylus at rest`);
  }
  if (nearest(layers.cueLever, pixels(poses.rest, 0)) < LEVER_AIR) {
    errors.push(`the cue lever is closer than ${LEVER_AIR} px to the arm at rest`);
  }
  return errors;
}

/**
 * The problems of the settings panel: it covers the display and the platter, so
 * it reaches from the top of the display to the bottom of the back of the sleeve.
 */
function settingsProblems(layers, valid) {
  const errors = [];
  if (!valid.has("settings")) return errors;
  const { settings } = layers;
  if (valid.has("display") && settings.y > layers.display.y) {
    errors.push("layer settings is short of the top of display");
  }
  if (valid.has("sleeveBack") && settings.y + settings.h < layers.sleeveBack.y + layers.sleeveBack.h) {
    errors.push("layer settings is short of the bottom of sleeveBack");
  }
  return errors;
}

/** The problems of the panel rects: each ends at `PANEL_BOTTOM` at the latest, clear of the fader row. */
function panelProblems(layers, valid) {
  const errors = [];
  for (const name of PANELS.filter((n) => valid.has(n))) {
    if (layers[name].y + layers[name].h > PANEL_BOTTOM) {
      errors.push(`layer ${name} ends below art y ${PANEL_BOTTOM}`);
    }
    if (valid.has("volume")) {
      const air = gap(layers[name], layers.volume);
      if (air >= 0 && air < MIN_AIR) errors.push(`layer ${name} is closer than ${MIN_AIR} px to volume`);
      else if (air < 0) errors.push(`layer ${name} overlaps volume`);
    }
  }
  return errors;
}

/** Returns the problems of a layout as messages; an empty list means it is valid. */
export function validateLayout(layout) {
  const errors = [];
  const { width, height } = layout.size ?? {};
  const base = `${width}x${height} base size`;
  const bounds = { x: 0, y: 0, w: width, h: height };

  if (TONE_NAMES.join() !== (layout.palette ?? []).join()) {
    errors.push(`palette must list ${TONE_NAMES.join(", ")}`);
  }

  const layers = layout.layers ?? {};
  const valid = new Set();
  for (const name of REQUIRED_LAYERS) {
    if (!(name in layers)) {
      errors.push(`layer ${name} is missing`);
    } else if (!isRect(layers[name])) {
      errors.push(`layer ${name} needs whole x, y and a positive whole w, h`);
    } else if (!contains(bounds, layers[name])) {
      errors.push(`layer ${name} is outside the ${base}`);
    } else {
      valid.add(name);
    }
  }

  const anchors = layout.anchors ?? {};
  for (const name of REQUIRED_ANCHORS) {
    const { x, y } = anchors[name] ?? {};
    if (!(name in anchors)) {
      errors.push(`anchor ${name} is missing`);
    } else if (!whole(x) || !whole(y) || x < 0 || y < 0 || x >= width || y >= height) {
      errors.push(`anchor ${name} is outside the ${base}`);
    }
  }

  const spacing = (name, others) => {
    for (const other of others.filter((n) => valid.has(n))) {
      const air = gap(layers[name], layers[other]);
      if (air < 0) errors.push(`layer ${name} overlaps ${other}`);
      else if (air < MIN_AIR) errors.push(`layer ${name} is closer than ${MIN_AIR} px to ${other}`);
    }
  };
  errors.push(...settingsProblems(layers, valid));
  errors.push(...panelProblems(layers, valid));
  if (valid.has("bay")) spacing("bay", BAY_CLEAR_OF);
  for (const name of ARM_FITTINGS.filter((n) => valid.has(n))) {
    if (valid.has("chassis") && !contains(layers.chassis, layers[name])) errors.push(`layer ${name} is outside the chassis`);
    spacing(name, ["platter"]);
  }
  KEYS.forEach((name, i) => valid.has(name) && spacing(name, KEYS.slice(0, i)));
  if (valid.has("volume")) spacing("volume", KEYS);
  errors.push(...faderProblems(layout, valid));
  errors.push(...textProblems(layout.text ?? {}, layers, valid));
  errors.push(...armProblems(layout, valid));

  ROUND.forEach((name, i) => {
    if (!valid.has(name)) return;
    const outer = ROUND[i - 1];
    if (outer && valid.has(outer) && !contains(layers[outer], layers[name])) {
      errors.push(`layer ${name} is not inside ${outer}`);
    }
    const { w, h } = layers[name];
    const spindle = anchors.spindle;
    if (w % 2 === 0 || h % 2 === 0) {
      errors.push(`layer ${name} needs odd sizes so that it has a middle pixel`);
    } else if (spindle) {
      const centre = centreOf(layers[name]);
      if (centre.x !== spindle.x || centre.y !== spindle.y) {
        errors.push(`layer ${name} is not centred on the spindle`);
      }
    }
  });

  return errors;
}

/** Reads and validates a layout file (the committed one by default). */
export function readLayout(url = LAYOUT) {
  const layout = JSON.parse(readFileSync(url, "utf8"));
  const errors = validateLayout(layout);
  if (errors.length > 0) throw new Error(`invalid layout:\n- ${errors.join("\n- ")}`);
  return layout;
}
