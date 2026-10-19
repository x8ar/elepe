// Arm-shadow sheet: the shadow of every `arm` pose while the arm is lifted
// (design.md, "Amendment: Tonearm round 2", decision 6). 2 x (14 + m) frames:
// every pose "lifted k = 2", then every pose "lifted k = 3". There is no shadow
// when the needle is down (the UI draws none), and no checker.
//
// A frame is the `shade` silhouette of the arm pose plus its outline (a softer
// tone than the arm's ink outline, so the shadow never competes with the arm;
// the UI clips it off the platter, see `platterCircle` in mockup.mjs), minus every
// pixel that, once the UI shifts the frame by (k, k) art pixels, would fall on
// or 4-adjacent to the arm or its outline: 1 px of background always separates
// the shadow from the arm.
//
// The shadow is derived from the winning `arm` sheet: a retouched
// `retouched/arm.png` wins over the generated one, so retouching the arm
// changes the shadow too (and its approval goes stale, on purpose).
import { existsSync } from "node:fs";
import { join } from "node:path";

import { SHADE, createCanvas, toImage } from "../draw.mjs";
import { loadPalette } from "../palette.mjs";
import { readPng } from "../png.mjs";
import { defaultDirs, sizeProblem } from "../workspace.mjs";
import arm from "./arm.mjs";

/**
 * The image of the winning arm: the retouched PNG when there is one, else the generated sheet.
 * @param {any} layout
 * @param {any} palette
 * @param {{ retouched: string }} dirs
 */
export function winningArm(layout, palette, dirs) {
  const file = join(dirs.retouched, "arm.png");
  if (!existsSync(file)) return arm.generate(layout, palette);
  const image = readPng(file);
  const { w, h } = arm.frame(layout);
  const wrong = sizeProblem(image, { width: w * arm.count, height: h });
  if (wrong) throw new Error(`retouched/arm.png ${wrong}`);
  return image;
}

/** The lifts the sheet draws, in frame order: every pose lifted by the first, then every pose lifted by the next. */
export const LIFTS = [2, 3];

const NEAR = [
  [0, 0],
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

/**
 * The shadow sheet of an arm image: for each lift in `LIFTS` and each pose,
 * the silhouette without the pixels that would touch the arm once shifted.
 * @param {{ width: number, height: number, data: Uint8Array }} image
 * @param {any} layout
 */
export function fromArm(image, layout) {
  const { w, h } = arm.frame(layout);
  const wrong = sizeProblem(image, { width: w * arm.count, height: h });
  if (wrong) throw new Error(`the arm image ${wrong}`);
  const out = createCanvas(w * arm.count * 2, h);
  for (let index = 0; index < arm.count; index++) {
    const solid = (x, y) => x >= 0 && y >= 0 && x < w && y < h && image.data[(y * image.width + index * w + x) * 4 + 3] !== 0;
    LIFTS.forEach((k, step) => {
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          if (!solid(x, y)) continue;
          if (NEAR.some(([dx, dy]) => solid(x + k + dx, y + k + dy))) continue;
          out.px[y * out.width + (step * arm.count + index) * w + x] = SHADE;
        }
      }
    });
  }
  return out;
}

/**
 * @param {any} layout
 * @param {any} [palette]
 * @param {{ retouched: string }} [dirs] the workspace whose retouched arm wins
 */
const draw = (layout, palette = loadPalette(), dirs = defaultDirs()) => fromArm(winningArm(layout, palette, dirs), layout);

export default {
  name: "arm-shadow",
  count: 2 * arm.count,
  frame: arm.frame,
  anchor: arm.anchor,
  draw,
  fromArm,
  generate: (layout, palette, /** @type {{ retouched: string }} */ dirs = defaultDirs()) => toImage(draw(layout, palette, dirs), palette),
};

