// The half-tone pass of the tonearm frames. A checkerboard cannot survive
// rotsprite (the rotation and the box average smear it), so the master is
// turned first and the pass runs on every frame afterwards: where a wide area
// of sage meets a wide area of shade, the boundary becomes the project's
// half-and-half checker, a light (sage) pixel where (x + y) is even and a dark
// (shade) pixel where it is odd, the same lattice as the record and the chassis.
//
// Only the sage and shade pixels of a boundary are ever changed. Outlines
// (ink), highlights (mist) and transparent pixels are left alone, and so is
// everything that is not a wide area:
//  - a pixel must sit on a wide surface, inside a block of opaque pixels at
//    least `MIN_SURFACE` square. The 4 px tube of the arm never does, so it
//    keeps its solid shade, mist, sage and shade bands, even where it steps
//    sideways and two of its long 1 px bands meet end to end;
//  - across the boundary, the sage and the shade must each run at least
//    `MIN_RUN` pixels, so a thin highlight edge stays solid;
//  - along the boundary, each side must be at least `MIN_THICKNESS` pixels
//    thick, so the end of a 1 px line that meets a wide area is left alone.
import { CLEAR, SAGE, SHADE, fromImage, getPixel, setPixel, toImage } from "./draw.mjs";

/** The side, in pixels, of the opaque block that a pixel must lie in to be on a wide surface. */
export const MIN_SURFACE = 5;

/** How far each side of a boundary must run, in pixels. */
export const MIN_RUN = 3;

/** How thick each side of a boundary must be along it, in pixels. */
export const MIN_THICKNESS = 2;

const DIRECTIONS = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];
const OTHER = { [SAGE]: SHADE, [SHADE]: SAGE };
const SPAN = Array.from({ length: MIN_SURFACE }, (_, i) => i);

/** Whether (x, y) lies in a whole `MIN_SURFACE` square block of opaque pixels. */
const onWideSurface = (canvas, x, y) =>
  SPAN.some((top) =>
    SPAN.some((left) =>
      SPAN.every((row) => SPAN.every((col) => getPixel(canvas, x - left + col, y - top + row) !== CLEAR)),
    ),
  );

/** The run of `tone` that starts at (x, y) and heads along (dx, dy), counted up to `MIN_RUN`. */
function run(canvas, x, y, [dx, dy], tone) {
  let length = 0;
  while (length < MIN_RUN && getPixel(canvas, x + length * dx, y + length * dy) === tone) length++;
  return length;
}

/** The run of `tone` through (x, y) across the direction (dx, dy), both ways, counted up to `MIN_THICKNESS`. */
function thickness(canvas, x, y, [dx, dy], tone) {
  let length = 1;
  for (const sign of [1, -1]) {
    for (let step = 1; length < MIN_THICKNESS && getPixel(canvas, x + sign * step * dy, y + sign * step * dx) === tone; step++) length++;
  }
  return length;
}

/**
 * The pixels of every sage and shade boundary that lies on a wide surface and
 * whose two sides both run far enough and are thick enough: the last pixel of each side.
 * @returns {Array<[number, number]>}
 */
export function halftoneBand(canvas) {
  const band = [];
  for (let y = 0; y < canvas.height; y++) {
    for (let x = 0; x < canvas.width; x++) {
      const tone = getPixel(canvas, x, y);
      if (!(tone in OTHER) || !onWideSurface(canvas, x, y)) continue;
      const crosses = DIRECTIONS.some(
        ([dx, dy]) =>
          getPixel(canvas, x + dx, y + dy) === OTHER[tone] &&
          onWideSurface(canvas, x + dx, y + dy) &&
          run(canvas, x, y, [-dx, -dy], tone) >= MIN_RUN &&
          run(canvas, x + dx, y + dy, [dx, dy], OTHER[tone]) >= MIN_RUN &&
          thickness(canvas, x, y, [dx, dy], tone) >= MIN_THICKNESS &&
          thickness(canvas, x + dx, y + dy, [dx, dy], OTHER[tone]) >= MIN_THICKNESS,
      );
      if (crosses) band.push([x, y]);
    }
  }
  return band;
}

/**
 * A copy of the canvas with its wide sage and shade boundaries turned into
 * the checker. The thickness and run rules keep a checker pixel from ending up
 * without a neighbour of its tone (an orphan); the tests check this on a
 * scatter of fields, so `dropOrphans` is not needed here.
 *
 * `only` is an optional mask: the set of pixel indices (`y * width + x`) the
 * pass may change. The boundaries are still found on the whole canvas, so the
 * tonearm can half-tone its counterweight and keep every other part solid.
 * @param {{ only?: Set<number> }} [options]
 */
export function halftoneCanvas(canvas, { only } = {}) {
  const out = { ...canvas, px: Uint8Array.from(canvas.px) };
  for (const [x, y] of halftoneBand(canvas)) {
    if (only && !only.has(y * canvas.width + x)) continue;
    setPixel(out, x, y, (x + y) % 2 === 0 ? SAGE : SHADE);
  }
  return out;
}

/** The pass on an RGBA image in the palette (anything outside the palette is an error). */
export const halftoneImage = (image, palette) =>
  toImage(halftoneCanvas(fromImage(image, palette)), palette);

/**
 * The pass on a strip of frames, one frame at a time, so a band never crosses
 * the join of two frames and each frame's lattice starts at its own corner.
 */
export function halftoneFrames(image, palette, frameWidth) {
  const { width, height } = image;
  if (width % frameWidth !== 0) throw new Error(`a ${width} px strip is not whole ${frameWidth} px frames`);
  const out = { width, height, data: new Uint8Array(image.data.length) };
  for (let first = 0; first < width; first += frameWidth) {
    const frame = { width: frameWidth, height, data: new Uint8Array(frameWidth * height * 4) };
    for (let y = 0; y < height; y++) {
      const row = image.data.subarray((y * width + first) * 4, (y * width + first + frameWidth) * 4);
      frame.data.set(row, y * frameWidth * 4);
    }
    const done = halftoneImage(frame, palette);
    for (let y = 0; y < height; y++) {
      out.data.set(done.data.subarray(y * frameWidth * 4, (y + 1) * frameWidth * 4), (y * width + first) * 4);
    }
  }
  return out;
}
