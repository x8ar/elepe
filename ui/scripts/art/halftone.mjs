// The half-tone pass of the tonearm frames. A checkerboard cannot survive
// rotsprite (the rotation and the box average smear it), so the master is
// turned first and the pass runs on every frame afterwards: where a wide area
// of sage meets a wide area of shade, the boundary becomes the project's
// half-and-half checker, a light (sage) pixel where (x + y) is even and a dark
// (shade) pixel where it is odd, the same lattice as the record and the chassis.
//
// Only the sage and shade pixels of a boundary are ever changed. Outlines
// (ink), highlights (mist) and transparent pixels are left alone, and so is
// every boundary where either side is a thin feature (see `MIN_RUN`): the 4 px
// tube of the arm keeps its solid shade, mist, sage and shade bands.
import { SAGE, SHADE, findOrphans, fromImage, getPixel, setPixel, toImage } from "./draw.mjs";

/** How far each side of a boundary must run, in pixels, for it to count as a wide area. */
export const MIN_RUN = 3;

const DIRECTIONS = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];
const OTHER = { [SAGE]: SHADE, [SHADE]: SAGE };

/** The run of `tone` that starts at (x, y) and heads along (dx, dy), counted up to `MIN_RUN`. */
function run(canvas, x, y, [dx, dy], tone) {
  let length = 0;
  while (length < MIN_RUN && getPixel(canvas, x + length * dx, y + length * dy) === tone) length++;
  return length;
}

/**
 * The pixels of every sage and shade boundary whose two sides are both wide:
 * the last pixel of each side, measured along the direction that crosses the
 * boundary (so a glint that cuts the row also cuts the band on that row).
 * @returns {Array<[number, number]>}
 */
function bandOf(canvas) {
  const band = [];
  for (let y = 0; y < canvas.height; y++) {
    for (let x = 0; x < canvas.width; x++) {
      const tone = getPixel(canvas, x, y);
      if (!(tone in OTHER)) continue;
      const crosses = DIRECTIONS.some(([dx, dy]) => {
        if (getPixel(canvas, x + dx, y + dy) !== OTHER[tone]) return false;
        return (
          run(canvas, x, y, [-dx, -dy], tone) >= MIN_RUN &&
          run(canvas, x + dx, y + dy, [dx, dy], OTHER[tone]) >= MIN_RUN
        );
      });
      if (crosses) band.push([x, y]);
    }
  }
  return band;
}

/**
 * A copy of the canvas with its wide sage and shade boundaries turned into
 * the checker. A checker pixel that ends up with no neighbour of its tone
 * would read as noise, so it goes back to the other tone (`findOrphans`,
 * the same test `dropOrphans` uses, limited to the pixels this pass wrote).
 */
export function halftoneCanvas(canvas) {
  const out = { ...canvas, px: Uint8Array.from(canvas.px) };
  const band = bandOf(canvas);
  for (const [x, y] of band) setPixel(out, x, y, (x + y) % 2 === 0 ? SAGE : SHADE);
  const written = new Set(band.map(([x, y]) => y * canvas.width + x));
  for (const tone of [SAGE, SHADE]) {
    for (const [x, y] of findOrphans(out, tone)) {
      if (written.has(y * canvas.width + x)) setPixel(out, x, y, OTHER[tone]);
    }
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
