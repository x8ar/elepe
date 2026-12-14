// Flip sheet: the record seen edge-on while a side change turns it over in
// place (R2-D8). Seen from above, a disc that turns about its vertical axis
// narrows to an edge and widens again, so the sheet holds what the scene
// cannot scale without leaving the art grid:
//   - the record's own canvas squashed to 70 % and 35 % of its width, by the
//     nearest column (Pillow's `resize((columns, 125), NEAREST)` of the
//     approved prototype), so its lit rim, dither, baked wedges and label hole
//     squash with it and stay lit on the left; widening again reuses the same
//     bodies (the new side's difference is its rings and its label, which the
//     scene draws), and the full-width body is the `record` sprite itself;
//   - the edge: an ink band with a mist highlight;
//   - the shadow under the lifted record: one solid ink ellipse as tall as the
//     record and as wide as its body, for 100 %, 70 %, 35 % and the edge. It
//     is drawn seated; the scene moves it down by whole art pixels;
//   - the sheen frame in effect squashed the same way, at each width: the
//     prototype squashed a screenshot, so its squashed record carries the
//     glint of the `sheen` layer, and the scene hides that layer while the
//     flip sheet's overlays stand in for it.
// Positions and sizes come from the `record` layer.
import { CLEAR, INK, MIST, createCanvas, discMask, fillMask, getPixel, setPixel, toImage } from "../draw.mjs";
import { strip } from "./parts.mjs";
import { draw as drawRecord } from "./record.mjs";
import { SHEEN_FRAMES, draw as drawSheen } from "./sheen.mjs";

/**
 * How much of its width the record keeps at each squash step, and the columns that is on the 125 px
 * record: 70 % is 88 columns and 35 % is 44. `rings-squash` and `label-ring` squash by the same widths.
 */
export const SQUASH_WIDTHS = [
  { factor: 0.7, columns: 88 },
  { factor: 0.35, columns: 44 },
];

/**
 * Where each group of frames starts: the bodies (one per squash width), the edge, the four shadows
 * (100 %, 70 %, 35 %, edge) and the sheen overlays (the four sheen frames at 70 %, then at 35 %).
 */
export const FLIP_FRAMES = { body: 0, edge: SQUASH_WIDTHS.length, shadow: SQUASH_WIDTHS.length + 1, sheen: SQUASH_WIDTHS.length + 5 };

/** The edge of the prototype: columns 61 to 64 (4 px), rows 1 to 123, a mist line down column 63, rows 3 to 121. */
const EDGE = { left: 61, width: 4, top: 1, bottom: 123, mistColumn: 63, mistTop: 3, mistBottom: 121 };

/** Frame `index` of a strip of frames `w` by `h`, as a canvas of its own. */
function frameOf(source, index, w, h) {
  const out = createCanvas(w, h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) setPixel(out, x, y, getPixel(source, index * w + x, y));
  return out;
}

/**
 * The canvas at `columns` columns by the nearest column, centred as the prototype does: output column i
 * reads source column floor((i + 0.5) x width / columns), and the first lands on (width - columns) / 2
 * rounded down. An even count cannot be centred on an odd canvas: it sits half a pixel left of the middle.
 */
function squash(source, columns) {
  const { width, height } = source;
  const out = createCanvas(width, height);
  const left = Math.floor((width - columns) / 2);
  for (let i = 0; i < columns; i++) {
    const from = Math.floor(((i + 0.5) * width) / columns);
    for (let y = 0; y < height; y++) setPixel(out, left + i, y, getPixel(source, from, y));
  }
  return out;
}

/** The edge's shadow: a lens as tall as the record, 4 columns at its middle and 2 toward its ends. */
function edgeShadow(w, h) {
  const out = createCanvas(w, h);
  const mid = (h - 1) / 2;
  for (let y = 0; y < h; y++) {
    const round = Math.sqrt(Math.max(0, 1 - ((y - mid) / (h / 2)) ** 2));
    const columns = Math.min(EDGE.width, Math.max(2, 2 * Math.round((EDGE.width / 2) * round)));
    for (let x = 0; x < columns; x++) setPixel(out, EDGE.left + (EDGE.width - columns) / 2 + x, y, INK);
  }
  return out;
}

export function draw(layout) {
  const { w, h } = layout.layers.record;
  const mid = (w - 1) / 2;
  const record = drawRecord(layout);
  const sheen = drawSheen(layout);

  // The record's silhouette with its hole filled: the shadow of a solid disc.
  const disc = createCanvas(w, h);
  fillMask(disc, discMask(disc, mid, mid, mid), INK);

  const edge = createCanvas(w, h);
  for (let y = EDGE.top; y <= EDGE.bottom; y++) {
    for (let x = EDGE.left; x < EDGE.left + EDGE.width; x++) setPixel(edge, x, y, INK);
  }
  for (let y = EDGE.mistTop; y <= EDGE.mistBottom; y++) setPixel(edge, EDGE.mistColumn, y, MIST);

  const frames = [
    ...SQUASH_WIDTHS.map(({ columns }) => squash(record, columns)),
    edge,
    disc,
    ...SQUASH_WIDTHS.map(({ columns }) => squash(disc, columns)),
    edgeShadow(w, h),
    ...SQUASH_WIDTHS.flatMap(({ columns }) =>
      SHEEN_FRAMES.map((_frame, k) => squash(frameOf(sheen, k, w, h), columns)),
    ),
  ];
  return strip(w, h, frames.length, (c, index) => {
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const value = getPixel(frames[index], x, y);
        if (value !== CLEAR) setPixel(c, x, y, value);
      }
    }
  });
}

export default {
  name: "flip",
  count: FLIP_FRAMES.sheen + SQUASH_WIDTHS.length * SHEEN_FRAMES.length,
  frame: ({ layers }) => ({ w: layers.record.w, h: layers.record.h }),
  anchor: ({ layers }) => ({ x: (layers.record.w - 1) / 2, y: (layers.record.h - 1) / 2 }),
  draw,
  generate: (layout, palette) => toImage(draw(layout), palette),
};
