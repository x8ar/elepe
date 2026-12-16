// Record-size sheet: the record as it is drawn in flight when R2-D2 puts a record on the turntable, R2-D3 takes
// it off and a change of disc swaps one for another (G3 round 2, widened at round 3). The record leaves the sleeve
// at the sleeve's size and grows to its own through twelve sizes in between (R3-4: one smooth line of 14 grow ticks),
// so the scene needs a disc and a label ring at each size that stay on the art grid: scaling the 125 px `record`
// sprite on screen would leave it.
//
// Twenty-four frames of 125 x 125, each anchored on the record's middle like `flip`:
//   - 0 to 11, the discs of `DISC_SIZES`: the `record` recipe at that diameter (`drawDisc` of `record.mjs`), so
//     the rim is one lit pixel circle, the two sheen wedges keep their angles with their radii scaled by size /
//     125, and the hole for the label is `labelSize(size)` across. A disc is DRAWN, never the sprite resampled:
//     the prototype resized `record.png` by the nearest pixel, which drops and doubles whole steps of the rim and
//     thins the sheen to a scatter;
//   - 12 to 23, the label rings of the same sizes: the `label-ring` recipe (`drawRing` of `label-ring.mjs`) at
//     `labelSize(size)`, closed, with a clear hole for the label. There is no spindle cap in it (R3-2): the spindle
//     is a fixed layer of the scene and the sheet `spindle`, and the hole it shows through is cut in the label's clip.
// The 125 disc is the `record` sprite and its ring is frame 0 of `label-ring`, so neither is in this sheet. The
// label itself is never in it: it is a vector the scene draws and clips by the ring's hole. The rings that travel
// with the record (R3-1) are not in it either: they are the circles of `rings-size`, shared by every disc size.
//
// The ring's diagonal stair steps leave single clear pixels between its outline and its lit ring, which no side of
// the interior reaches. `drawRing` of `label-ring.mjs` paints them `ink` at every size (R3-2, decided 2026-12-16), so
// the clip of a ring is exactly its 4-connected interior, and the ring and its clip are exactly the disc's hole.
//
// Even sizes sit on the middle of two columns and two rows (61.5 in the cell), half a pixel left of and above the
// cell's own middle, as the approved squashed bodies of `flip` do.
import { CLEAR, toImage } from "../draw.mjs";
import { drawRing } from "./label-ring.mjs";
import { strip } from "./parts.mjs";
import { drawDisc } from "./record.mjs";

/**
 * The sizes a record is drawn at between the sleeve and the platter: 82 is the sleeve's size (the bay's 90 less
 * the 4 px inset on each side, which the UI's `bayCover` is), and the other eleven are the plan's
 * 82 + 43 x smoothstep(i / 14), rounded, for i = 2 to 12; 125 is the record itself and is not in the sheet. The plan's
 * 83 and 124 (i = 1 and 13) are dropped on purpose: their label rings would be 25 and 38 px, between neighbours of 26
 * and 39, so the label would shrink for one tick while the disc grows. Tick 1 holds 82 and tick 13 is already 125,
 * each within 1 px of the formula (design.md, "G3 round 3 amendments", "Art").
 */
export const DISC_SIZES = [82, 84, 87, 91, 95, 99, 104, 108, 112, 116, 120, 123];

/** Where each group of frames starts: the twelve discs, then the twelve rings. */
export const RECORD_SIZE_FRAMES = { disc: 0, ring: DISC_SIZES.length };

/** The size of the record and of its label, which the proportion of every other size is taken from. */
const RECORD = 125;
const LABEL = 39;

/**
 * The size of the label's hole on a disc of `size`: 39 x size / 125 made the parity of the size, so that the hole
 * and the disc share one middle (26, 26, 27, 29, 29, 31, 32, 34, 34, 36, 38 and 39 for the twelve sizes; 39 for 125).
 */
export function labelSize(size) {
  const parity = size % 2;
  return 2 * Math.round(((LABEL * size) / RECORD - parity) / 2) + parity;
}

/**
 * Paints a ring on the middle of a frame. A ring and the disc it belongs to have the parity of the same size, so
 * both land on the same middle: floor((125 - n) / 2) is the first column of an n wide shape of either parity.
 */
function placeRing(frame, ring) {
  const at = Math.floor((frame.width - ring.width) / 2);
  ring.px.forEach((value, i) => {
    if (value !== CLEAR) frame.px[(at + Math.floor(i / ring.width)) * frame.width + at + (i % ring.width)] = value;
  });
}

export function draw({ layers }) {
  const { w, h } = layers.record;
  return strip(w, h, 2 * DISC_SIZES.length, (frame, index) => {
    const size = DISC_SIZES[index % DISC_SIZES.length];
    if (index < RECORD_SIZE_FRAMES.ring) frame.px.set(drawDisc(w, size, labelSize(size)).px);
    else placeRing(frame, drawRing(labelSize(size)));
  });
}

export default {
  name: "record-size",
  count: 2 * DISC_SIZES.length,
  frame: ({ layers }) => ({ w: layers.record.w, h: layers.record.h }),
  anchor: ({ layers }) => ({ x: (layers.record.w - 1) / 2, y: (layers.record.h - 1) / 2 }),
  draw,
  generate: (layout, palette) => toImage(draw(layout), palette),
};
