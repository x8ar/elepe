// Reader and validator for design/art/layout.json, the single source of art
// geometry (design.md, "Single source of art geometry"). Generators, the
// mockup and the UI scene all read positions from here.
import { readFileSync } from "node:fs";

import { TONE_NAMES } from "./palette.mjs";

const LAYOUT = new URL("../../../design/art/layout.json", import.meta.url);

export const REQUIRED_LAYERS = [
  "chassis",
  "topBar",
  "display",
  "platter",
  "record",
  "label",
  "armBase",
  "targetLight",
  "keyStartStop",
  "key33",
  "key45",
  "bay",
  "sleeveBack",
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

/** What the sleeve bay must keep clear of (the record and label sit inside the platter). */
const BAY_CLEAR_OF = [
  "topBar",
  "display",
  "platter",
  "armBase",
  "targetLight",
  "keyStartStop",
  "key33",
  "key45",
];
/** The keys keep their distance from each other as well. */
const KEYS = ["keyStartStop", "key33", "key45"];
/** Round layers: concentric on the spindle, each inside the one before. */
const ROUND = ["platter", "record", "label"];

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
  if (valid.has("bay")) spacing("bay", BAY_CLEAR_OF);
  KEYS.forEach((name, i) => valid.has(name) && spacing(name, KEYS.slice(0, i)));
  errors.push(...textProblems(layout.text ?? {}, layers, valid));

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
