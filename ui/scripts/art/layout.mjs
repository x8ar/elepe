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
];
export const REQUIRED_ANCHORS = ["spindle", "armPivot"];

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
/** Round layers: concentric on the spindle, each inside the one before. */
const ROUND = ["platter", "record", "label"];

const whole = (n) => Number.isInteger(n);
const isRect = (r) => [r?.x, r?.y, r?.w, r?.h].every(whole) && r.w > 0 && r.h > 0;
const overlaps = (a, b) =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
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

  if (valid.has("bay")) {
    for (const name of BAY_CLEAR_OF.filter((n) => valid.has(n))) {
      if (overlaps(layers.bay, layers[name])) errors.push(`layer bay overlaps ${name}`);
    }
  }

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
