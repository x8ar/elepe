// Sheen sheet: the glint that travels over the record while it turns. Each
// frame holds the two opposite wedges of the record's own sheen (shade, on
// the same checker, so the pixels line up), a little wider or narrower and
// turned a few degrees, with a sage highlight in the core of each wedge. The
// UI steps through the four frames at no more than 10 a second. Everything
// outside the wedges is clear so the record shows through.
import { SAGE, SHADE, setPixel, toImage } from "../draw.mjs";
import { strip } from "./parts.mjs";

/** Where the wedges lie, matching the record sheet: this direction (degrees, y down) and its opposite. */
const AXIS = -40;
/** Radii of the sheen on the record, and of the brighter core. */
const OUTER = [24, 56];
const CORE = [30, 50];
const CORE_HALF_ANGLE = 5;

/** Per frame: how far the wedges are turned from the axis and their half angle. All four differ. */
export const SHEEN_FRAMES = [
  { shift: -4, half: 15 },
  { shift: 0, half: 13 },
  { shift: 4, half: 15 },
  { shift: 0, half: 17 },
];

/** The smallest angle in degrees between two directions. */
const turnBetween = (a, b) => Math.abs(((a - b + 540) % 360) - 180);

export function draw({ layers }) {
  const { w, h } = layers.record;
  const mid = (w - 1) / 2;
  return strip(w, h, SHEEN_FRAMES.length, (c, index) => {
    const { shift, half } = SHEEN_FRAMES[index];
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        // The checker of the record sheet (Bayer level 8): lit where x + y is even.
        if ((x + y) % 2 !== 0) continue;
        const [dx, dy] = [x - mid, y - mid];
        const radius = Math.hypot(dx, dy);
        const angle = (Math.atan2(dy, dx) * 180) / Math.PI;
        const off = Math.min(turnBetween(angle, AXIS + shift), turnBetween(angle, AXIS + shift + 180));
        if (radius < OUTER[0] || radius > OUTER[1] || off > half) continue;
        const core = radius >= CORE[0] && radius <= CORE[1] && off <= CORE_HALF_ANGLE;
        setPixel(c, x, y, core ? SAGE : SHADE);
      }
    }
  });
}

export default {
  name: "sheen",
  count: SHEEN_FRAMES.length,
  frame: ({ layers }) => ({ w: layers.record.w, h: layers.record.h }),
  anchor: ({ layers }) => ({ x: (layers.record.w - 1) / 2, y: (layers.record.h - 1) / 2 }),
  draw,
  generate: (layout, palette) => toImage(draw(layout), palette),
};
