// Rings-size sheet: the track-gap rings of a record in flight (G3 round 3, R3-1). The record keeps its rings while it
// travels between the sleeve and the platter, so the scene needs a ring at every diameter a ring takes on a disc of
// each size. `rings` has one frame per radius at the record's own size; a ring in flight is that radius scaled by the
// disc's size, which is any diameter, so this sheet has one circle per DIAMETER, shared by every disc size: 82
// frames cover all twelve sizes of `record-size`, where one frame per radius and size would need about 400.
//
// Frame = diameter - 34, from the smallest ring of the smallest disc (26 px radius on 82 / 125, about 34) to the
// largest ring of the largest disc (57 px radius on 123 / 125, about 115). Each frame is as large as the record and
// anchored on its middle, like `rings`, and holds one closed one pixel `sage` circle.
//
// A ring has the parity of its diameter and shares the middle of the disc that has the same parity, at
// `cellOffset(n)` (the first column and row of an n wide shape in the cell): an odd circle is the midpoint circle on
// a pixel (`circlePoints`, so the odd diameters 53 to 115 are the `rings` frames of radius 26 to 57 pixel for pixel)
// and an even one is the edge of `roundMask`, centred on the middle of two columns and rows (61.5), as the even
// discs and label rings of `record-size` are.
import { SAGE, circlePoints, edgeMask, roundMask, setPixel, toImage } from "../draw.mjs";
import { strip } from "./parts.mjs";

/** The smallest and the largest diameter of a ring in flight. */
export const RINGS_SIZE_FIRST = 34;
export const RINGS_SIZE_LAST = 115;

/** The frame of the circle `diameter` across. */
export const ringsSizeFrame = (diameter) => diameter - RINGS_SIZE_FIRST;

/** The frames of the sheet: one per diameter, 34 to 115. */
const COUNT = RINGS_SIZE_LAST - RINGS_SIZE_FIRST + 1;

/** Paints the circle `diameter` across on the middle of a frame, at the first column and row `cellOffset(diameter)`. */
function drawCircle(frame, diameter) {
  const mid = Math.floor((frame.width - diameter) / 2) + (diameter - 1) / 2;
  if (diameter % 2 === 1) {
    for (const [dx, dy] of circlePoints((diameter - 1) / 2)) setPixel(frame, mid + dx, mid + dy, SAGE);
    return;
  }
  const edge = edgeMask(frame, roundMask(frame, mid, mid, diameter));
  edge.forEach((value, i) => {
    if (value === 1) frame.px[i] = SAGE;
  });
}

export function draw({ layers }) {
  const { w, h } = layers.record;
  return strip(w, h, COUNT, (frame, index) => drawCircle(frame, RINGS_SIZE_FIRST + index));
}

export default {
  name: "rings-size",
  count: COUNT,
  frame: ({ layers }) => ({ w: layers.record.w, h: layers.record.h }),
  anchor: ({ layers }) => ({ x: (layers.record.w - 1) / 2, y: (layers.record.h - 1) / 2 }),
  draw,
  generate: (layout, palette) => toImage(draw(layout), palette),
};
