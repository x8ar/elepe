// Arm-shadow sheet: the silhouette of every `arm` pose in `ink`, for the cast
// shadow that tells the lift (design.md, "Amendment: Tonearm from geometry").
// 2 x (14 + m) frames: every pose solid, then every pose as a checker (`ink`
// where (x + y) is even). The UI draws a frame under the arm, shifted by
// (k, k) art pixels: k = 1 solid when the needle is down, k = 2 and 3 checker
// while lifted. A (k, k) shift keeps the parity of x + y, and the frame
// anchor has the parity of the layout's `armPivot`, so the checker stays on
// the lattice of the whole device.
//
// The shadow is derived from the winning `arm` sheet: a retouched
// `retouched/arm.png` wins over the generated one, so retouching the arm
// changes the shadow too (and its approval goes stale, on purpose).
import { existsSync } from "node:fs";
import { join } from "node:path";

import { INK, createCanvas, toImage } from "../draw.mjs";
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

/**
 * The shadow sheet of an arm image: the silhouette of each of its frames, solid and then checker.
 * @param {{ width: number, height: number, data: Uint8Array }} image
 * @param {any} layout
 */
export function fromArm(image, layout) {
  const { w, h } = arm.frame(layout);
  const wrong = sizeProblem(image, { width: w * arm.count, height: h });
  if (wrong) throw new Error(`the arm image ${wrong}`);
  const out = createCanvas(w * arm.count * 2, h);
  for (let index = 0; index < arm.count; index++) {
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (image.data[(y * image.width + index * w + x) * 4 + 3] === 0) continue;
        out.px[y * out.width + index * w + x] = INK;
        if ((x + y) % 2 === 0) out.px[y * out.width + (arm.count + index) * w + x] = INK;
      }
    }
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

