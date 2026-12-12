// Arm-shadow sheet: the cast shadow of every `arm` pose (design.md, "Amendment:
// Tonearm round 2" decision 6 as superseded at G3: B2). One frame per pose, the
// same in every state: the arm's silhouette and outline in `shade`, swept from
// an offset of (1, 1) to (2, 2), minus the arm's own pixels, so the shadow
// touches the arm with no gap. It does not change when the needle is lifted or
// dropped: the lift reads from the cueing lever and the target light. There is
// no checker. The UI draws a frame under the arm with no offset, in `shade` as
// the sheet is off the platter and, as an alpha mask, in `ink` inside the platter
// circle (a shadow is one tone darker than what it falls on, G3 5.60e; see
// `shadowClip.ts` and `platterCircle` in mockup.mjs).
//
// A frame is the `arm` frame plus 2 px on the right and at the bottom (the
// overhang of the (2, 2) offset), on the same anchor.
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

/** The offsets the shadow is swept over, from the one that touches the arm to the farthest. */
export const OFFSETS = [1, 2];
/** Extra width and height of a shadow frame over an arm frame: the largest offset. */
export const OVERHANG = OFFSETS[OFFSETS.length - 1];

/**
 * The shadow frame size and anchor: the arm's, plus the overhang on the right and at the bottom.
 * @param {any} layout
 */
const frameOf = (layout) => {
  const { w, h } = arm.frame(layout);
  return { w: w + OVERHANG, h: h + OVERHANG };
};

/**
 * The shadow sheet of an arm image: for each pose, the silhouette swept by
 * every offset in `OFFSETS`, without the pixels of the arm itself.
 * @param {{ width: number, height: number, data: Uint8Array }} image
 * @param {any} layout
 */
export function fromArm(image, layout) {
  const { w, h } = arm.frame(layout);
  const wrong = sizeProblem(image, { width: w * arm.count, height: h });
  if (wrong) throw new Error(`the arm image ${wrong}`);
  const { w: sw, h: sh } = frameOf(layout);
  const out = createCanvas(sw * arm.count, sh);
  for (let index = 0; index < arm.count; index++) {
    const solid = (x, y) => x >= 0 && y >= 0 && x < w && y < h && image.data[(y * image.width + index * w + x) * 4 + 3] !== 0;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (!solid(x, y)) continue;
        for (const k of OFFSETS) {
          if (solid(x + k, y + k)) continue;
          out.px[(y + k) * out.width + index * sw + x + k] = SHADE;
        }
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
  count: arm.count,
  frame: frameOf,
  anchor: arm.anchor,
  draw,
  fromArm,
  generate: (layout, palette, /** @type {{ retouched: string }} */ dirs = defaultDirs()) => toImage(draw(layout, palette, dirs), palette),
};

