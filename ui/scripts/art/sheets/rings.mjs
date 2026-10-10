// Rings sheet: the track-gap rings of a record, one frame per ring radius.
// Each frame is as large as the record and anchored on its centre, and holds a
// single one pixel midpoint circle. The UI stacks one frame per track boundary
// of the side on the platter, at the radius that the boundary's position in
// the side calls for, so the rings carry information and a side with any
// number of tracks needs no variant of its own.
import { SAGE, circlePoints, createCanvas, setPixel, toImage } from "../draw.mjs";

/** Smallest and largest ring radius: clear of the label hole and of the rim. */
const FIRST_RADIUS = 26;
const LAST_RADIUS = 58;

/** The radius of each frame, in order: every whole radius from 26 to 58. */
export const RING_RADII = Array.from(
  { length: LAST_RADIUS - FIRST_RADIUS + 1 },
  (_, i) => FIRST_RADIUS + i,
);

export function draw({ layers }) {
  const { w, h } = layers.record;
  const c = createCanvas(w * RING_RADII.length, h);
  const [midX, midY] = [(w - 1) / 2, (h - 1) / 2];
  RING_RADII.forEach((radius, frame) => {
    for (const [dx, dy] of circlePoints(radius)) {
      setPixel(c, frame * w + midX + dx, midY + dy, SAGE);
    }
  });
  return c;
}

export default {
  name: "rings",
  count: RING_RADII.length,
  frame: ({ layers }) => ({ w: layers.record.w, h: layers.record.h }),
  anchor: ({ layers }) => ({ x: (layers.record.w - 1) / 2, y: (layers.record.h - 1) / 2 }),
  draw,
  generate: (layout, palette) => toImage(draw(layout), palette),
};
