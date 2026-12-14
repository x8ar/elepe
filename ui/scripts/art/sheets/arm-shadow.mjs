// Arm-shadow sheet: the cast shadow of every `arm` frame (design.md, "Amendment:
// Tonearm round 2" decision 6 as superseded at G3: B2, and at G3 round 2: R2-D6
// and R2-D12). 38 + 33 + 33 = 104 frames.
//
// Frames 0 to 37, one per pose, are the same in every state: the arm's silhouette
// and outline in `shade`, swept from an offset of (1, 1) to (2, 2), minus the
// arm's own pixels, so the shadow touches the arm with no gap. There is no
// checker. The UI draws a frame under the arm with no offset, in `shade` as the
// sheet is off the platter and, as an alpha mask, in `ink` inside the platter
// circle (a shadow is one tone darker than what it falls on, G3 5.60e; see
// `shadowClip.ts` and `platterCircle` in mockup.mjs).
//
// Frames 38 to 70, one per groove pose k (frame `FLOAT_FIRST + k`), are the
// float of the playing look (R2-D6): the same seated silhouette swept to (3, 3)
// as well, minus the seated arm, drawn under the SEATED arm. It is B2 stretched
// 1 px outward, never a translated copy, which opened a gap.
//
// Frames 71 to 103, one per groove pose k (frame `UP_FIRST + k`), are the ground
// shadow of the needle-up look (R2-D12, "A3 faithful", decided at the art gate):
// the seated silhouette swept by (0, 0), (1, 1) and (2, 2), minus the LIFTED arm
// (frame 38 + k of `arm`), drawn under the lifted arm. The shadow stays on the
// ground, so it is no farther out than B2; offset 0 fills the pixels the lifted
// headshell leaves, so nothing is left bare, and the only separation at the
// headshell is the arm's own 1 px rise.
//
// A frame is the `arm` frame plus 3 px on the right and at the bottom (the
// overhang of the float's (3, 3) offset), on the same anchor, because a sheet
// has one frame size: the other frames never reach the third column or row.
// The shadow sheet therefore has MORE frames than `arm` (104 against 71).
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
import arm, { LIFTED_FRAMES, POSE_FRAMES } from "./arm.mjs";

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

/** The offsets the shadow of a pose is swept over, from the one that touches the arm to the farthest. */
export const OFFSETS = [1, 2];
/** The offsets of a float frame: one more, the lift of 1 px. */
export const FLOAT_OFFSETS = [1, 2, 3];
/** The offsets of a needle-up frame: 0 fills what the lifted headshell leaves, and it goes no farther than B2. */
export const UP_OFFSETS = [0, 1, 2];
/** Extra width and height of a shadow frame over an arm frame: the largest offset of any frame. */
export const OVERHANG = FLOAT_OFFSETS[FLOAT_OFFSETS.length - 1];
/** The first float frame: frame `FLOAT_FIRST + k` is the float of groove pose k (the same index as its lifted arm). */
export const FLOAT_FIRST = POSE_FRAMES;
/** The first needle-up frame: frame `UP_FIRST + k` is the needle-up shadow of groove pose k. */
export const UP_FIRST = POSE_FRAMES + LIFTED_FRAMES;
/** The frames of the sheet: the poses, the float set and the needle-up set. */
export const FRAME_COUNT = POSE_FRAMES + 2 * LIFTED_FRAMES;

/**
 * The shadow frame size and anchor: the arm's, plus the overhang on the right and at the bottom.
 * @param {any} layout
 */
const frameOf = (layout) => {
  const { w, h } = arm.frame(layout);
  return { w: w + OVERHANG, h: h + OVERHANG };
};

/**
 * The shadow sheet of an arm image of 71 frames (the 38 poses, then the 33
 * lifted ones): for each pose, the silhouette swept by `OFFSETS`, without the
 * pixels of the arm itself; for each groove pose, the float (the seated
 * silhouette swept by `FLOAT_OFFSETS` without the seated arm) and the needle-up
 * ground shadow (the seated silhouette swept by `UP_OFFSETS` without the lifted
 * arm).
 * @param {{ width: number, height: number, data: Uint8Array }} image
 * @param {any} layout
 */
export function fromArm(image, layout) {
  const { w, h } = arm.frame(layout);
  const wrong = sizeProblem(image, { width: w * arm.count, height: h });
  if (wrong) throw new Error(`the arm image ${wrong}`);
  const { w: sw, h: sh } = frameOf(layout);
  const out = createCanvas(sw * FRAME_COUNT, sh);
  const solidIn = (index) => (x, y) => x >= 0 && y >= 0 && x < w && y < h && image.data[(y * image.width + index * w + x) * 4 + 3] !== 0;
  for (let index = 0; index < FRAME_COUNT; index++) {
    // The arm that casts the shadow is always the seated one; what the shadow is drawn under differs.
    const groove = (index - POSE_FRAMES) % LIFTED_FRAMES;
    const seated = solidIn(index < POSE_FRAMES ? index : groove);
    const offsets = index < POSE_FRAMES ? OFFSETS : index < UP_FIRST ? FLOAT_OFFSETS : UP_OFFSETS;
    // A pixel under the arm drawn over the shadow is hidden: the seated arm for a pose and a float, the lifted arm for the needle up.
    const over = index < UP_FIRST ? seated : solidIn(POSE_FRAMES + groove);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (!seated(x, y)) continue;
        for (const k of offsets) {
          if (over(x + k, y + k)) continue;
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
  count: FRAME_COUNT,
  frame: frameOf,
  anchor: arm.anchor,
  draw,
  fromArm,
  generate: (layout, palette, /** @type {{ retouched: string }} */ dirs = defaultDirs()) => toImage(draw(layout, palette, dirs), palette),
};

