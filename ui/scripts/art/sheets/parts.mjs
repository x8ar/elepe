// Pieces that more than one sheet draws, so that an overlay sheet and the
// chassis it lies over agree to the pixel.
import { CLEAR, MIST, createCanvas, setPixel } from "../draw.mjs";

/** Side of the triangular glass glints. */
export const GLINT = 4;
/** Dots on the platter rim: a multiple of 4, each 2 by 2 pixels and about 11 pixels from the next. */
export const STROBE_DOTS = 36;
/** Distance of the dot centres from the spindle, on the rim band of the platter well. */
export const STROBE_RADIUS = 64.5;

/**
 * A triangle of `size` steps (the display's `GLINT` by default; the plate's is
 * 3) growing from the corner (x, y) in direction (sx, sy): `size` pixels on the
 * corner's row, one fewer on each row after it.
 */
export function glint(canvas, x, y, sx, sy, size = GLINT) {
  for (let dy = 0; dy < size; dy++) {
    for (let dx = 0; dx < size - dy; dx++) setPixel(canvas, x + sx * dx, y + sy * dy, MIST);
  }
}

/**
 * Rounds to the middle of a pixel pair (a half-integer), the same way on both
 * sides of zero, so a 2 by 2 dot centred there is symmetric about the spindle.
 */
const pairCentre = (v) => Math.sign(v) * (Math.floor(Math.abs(v)) + 0.5);

/**
 * The centres of the strobe dots as offsets from the spindle, in order around
 * the ring. A dot has no middle pixel, so none sits on an axis: the ring is
 * turned by half a step, which also keeps it symmetric under a quarter turn
 * (the count is a multiple of 4) and under a mirror.
 */
export function strobeDotCentres() {
  return Array.from({ length: STROBE_DOTS }, (_, k) => {
    const angle = -Math.PI / 2 + (2 * Math.PI * (k + 0.5)) / STROBE_DOTS;
    return [
      pairCentre(STROBE_RADIUS * Math.cos(angle)),
      pairCentre(STROBE_RADIUS * Math.sin(angle)),
    ];
  });
}

/** Paints the 2 by 2 dot centred on (cx + dx, cy + dy), a half-integer position. */
export function stampDot(canvas, cx, cy, [dx, dy], value) {
  for (const oy of [-0.5, 0.5]) {
    for (const ox of [-0.5, 0.5]) setPixel(canvas, cx + dx + ox, cy + dy + oy, value);
  }
}

/**
 * A row of `count` frames, each `w` by `h`. `drawFrame(frame, index)` draws
 * into a canvas of its own, so a frame can never spill into its neighbour.
 */
export function strip(w, h, count, drawFrame) {
  const out = createCanvas(w * count, h);
  for (let index = 0; index < count; index++) {
    const frame = createCanvas(w, h);
    drawFrame(frame, index);
    frame.px.forEach((value, i) => {
      if (value !== CLEAR) out.px[Math.floor(i / w) * out.width + index * w + (i % w)] = value;
    });
  }
  return out;
}

/** Paints a bitmap given as rows of text: `#` is a pixel of `value`, anything else is left alone. */
export function stamp(canvas, rows, x, y, value) {
  rows.forEach((row, dy) => {
    [...row].forEach((cell, dx) => cell === "#" && setPixel(canvas, x + dx, y + dy, value));
  });
}
