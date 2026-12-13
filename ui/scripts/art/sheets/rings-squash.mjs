// Rings-squash sheet: the track-gap rings of a record seen while the record
// is squashed in a same-disc side change (R2-D8), one frame per ring radius at
// each squash width. Each frame is as large as the record and holds a single
// one pixel closed ellipse in the tone of the `rings` sheet: as tall as the
// ring (2 x radius + 1 rows, on the record's middle row) and as wide as that
// ring squashed by the same factor as the body of the `flip` sheet. The scene
// stacks one frame per track boundary of a side at the radius its track
// durations give, exactly as it does with `rings`, so the rings after the edge
// are the new side's own and never the old side's, mirrored.
//
// The ring is drawn, not resampled: squashing a one pixel circle by the nearest
// column (as the prototype did with a screenshot) drops the columns its steep
// sides stand on and breaks the ring into dashes. The squashed bodies of `flip`
// are 88 and 44 columns wide and so sit on the middle of columns 61 and 62
// (centre 61.5), as the prototype's do; every ring here is centred there too,
// with an even number of columns, so it follows the body's rim.
import { SAGE, createCanvas, setPixel, toImage } from "../draw.mjs";
import { SQUASH_WIDTHS } from "./flip.mjs";
import { RING_RADII } from "./rings.mjs";

/** The record's width: the full ring of radius r is 2r + 1 columns wide on it. */
const RECORD = 125;

/** Ring radii per width: the `rings` sheet's, 26 to 58. */
export const RADII = RING_RADII;

/** The columns of the squashed ring of a radius at a body of `columns` columns: even, as it is centred on 61.5. */
export const ringColumns = (radius, columns) => 2 * Math.round(((2 * radius + 1) * columns) / (2 * RECORD));

/**
 * The offsets (x from the left column of the ring, y from the record's middle row) of the one pixel
 * outline of the ellipse that is `ringColumns` wide and 2 x radius + 1 tall: the pixels whose
 * centres lie inside it and have a side on the outside. Such an outline of a convex shape has no
 * L-shaped corner and no gap, which the tests check for every frame.
 */
export function ringPoints(radius, columns) {
  const width = ringColumns(radius, columns);
  const [a, b] = [width / 2, radius + 0.5];
  const inside = (x, y) =>
    x >= 0 && x < width && Math.abs(y) <= radius && ((x + 0.5 - a) / a) ** 2 + (y / b) ** 2 <= 1;
  const edge = [];
  for (let y = -radius; y <= radius; y++) {
    for (let x = 0; x < width; x++) {
      if (!inside(x, y)) continue;
      if (![[-1, 0], [1, 0], [0, -1], [0, 1]].every(([dx, dy]) => inside(x + dx, y + dy))) edge.push([x, y]);
    }
  }
  return edge;
}

export function draw({ layers }) {
  const { w, h } = layers.record;
  const frames = SQUASH_WIDTHS.length * RADII.length;
  const c = createCanvas(w * frames, h);
  const middle = (h - 1) / 2;
  SQUASH_WIDTHS.forEach(({ columns }, widthIndex) => {
    RADII.forEach((radius, k) => {
      const left = Math.floor((w - ringColumns(radius, columns)) / 2);
      for (const [x, y] of ringPoints(radius, columns)) {
        setPixel(c, (widthIndex * RADII.length + k) * w + left + x, middle + y, SAGE);
      }
    });
  });
  return c;
}

export default {
  name: "rings-squash",
  count: SQUASH_WIDTHS.length * RADII.length,
  frame: ({ layers }) => ({ w: layers.record.w, h: layers.record.h }),
  anchor: ({ layers }) => ({ x: (layers.record.w - 1) / 2, y: (layers.record.h - 1) / 2 }),
  draw,
  generate: (layout, palette) => toImage(draw(layout), palette),
};
