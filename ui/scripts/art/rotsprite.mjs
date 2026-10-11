// Rotates pixel art without wrecking it (the RotSprite approach): scale the
// art up with Scale2x (EPX) three times, so that diagonals and corners are
// smooth at 8x; rotate with nearest neighbour, which adds no colour; shrink
// back with a box average; and snap every pixel to a palette tone. The result
// has only the four tones and full transparency, so it passes the palette
// check, and its edges keep the character of hand-placed pixels.
//
// It feeds the tonearm sheets: one retouched master gives every angle frame
// (`arm-down`: 12 groove angles and the runout; `arm-up`: the same and the
// rest). The master is the source of truth, the frames are drafts to retouch.
import { quantize } from "./quantize.mjs";

/** Scale2x passes: 2 ** 3 = 8 times the size. */
const PASSES = 3;

/**
 * The angles of the arm in degrees, clockwise from the pose the master is
 * drawn in (the outer groove). Twelve evenly spaced groove angles, the runout
 * past the last groove, and the rest position off the record. Provisional
 * values, settled when the master exists.
 */
export const ARM_ANGLES = {
  groove: Array.from({ length: 12 }, (_, i) => 2 * i),
  runout: 26,
  rest: -14,
};
export const armDownAngles = () => [...ARM_ANGLES.groove, ARM_ANGLES.runout];
export const armUpAngles = () => [...armDownAngles(), ARM_ANGLES.rest];

const pixelAt = (image, x, y) => image.data.subarray((y * image.width + x) * 4, (y * image.width + x) * 4 + 4);
const same = (a, b) => a.every((v, i) => v === b[i]);

/** Scale2x (EPX): doubles the image; a pixel's quarters take a neighbour's value where two neighbours agree. */
export function scale2x(image) {
  const { width, height } = image;
  const out = { width: width * 2, height: height * 2, data: new Uint8Array(width * height * 16) };
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const p = pixelAt(image, x, y);
      const edge = (nx, ny) => (nx < 0 || ny < 0 || nx >= width || ny >= height ? p : pixelAt(image, nx, ny));
      const [a, b, c, d] = [edge(x, y - 1), edge(x + 1, y), edge(x - 1, y), edge(x, y + 1)];
      const quarters = [
        same(c, a) && !same(c, d) && !same(a, b) ? a : p,
        same(a, b) && !same(a, c) && !same(b, d) ? b : p,
        same(d, c) && !same(d, b) && !same(c, a) ? c : p,
        same(b, d) && !same(b, a) && !same(d, c) ? d : p,
      ];
      quarters.forEach((value, q) => {
        out.data.set(value, ((2 * y + (q >> 1)) * out.width + 2 * x + (q & 1)) * 4);
      });
    }
  }
  return out;
}

/** Applies Scale2x `passes` times. */
export const scaleUp = (image, passes = PASSES) =>
  Array.from({ length: passes }).reduce((current) => scale2x(current), image);

/**
 * Rotates by `degrees`, clockwise on screen, about `pivot` (a point in pixel
 * units: the middle of pixel (3, 4) is { x: 3.5, y: 4.5 }). Each destination
 * pixel takes the nearest source pixel, or stays clear when it falls outside.
 */
export function rotateNearest(image, degrees, pivot) {
  const { width, height } = image;
  const out = { width, height, data: new Uint8Array(width * height * 4) };
  const [sin, cos] = [Math.sin((degrees * Math.PI) / 180), Math.cos((degrees * Math.PI) / 180)];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const [dx, dy] = [x + 0.5 - pivot.x, y + 0.5 - pivot.y];
      const sx = Math.floor(cos * dx + sin * dy + pivot.x);
      const sy = Math.floor(-sin * dx + cos * dy + pivot.y);
      if (sx >= 0 && sy >= 0 && sx < width && sy < height) {
        out.data.set(pixelAt(image, sx, sy), (y * width + x) * 4);
      }
    }
  }
  return out;
}

/** Turns a master that is already scaled up and shrinks it back (the part that depends on the angle). */
function turnScaled(big, { width, height }, palette, degrees, pivot) {
  const factor = 2 ** PASSES;
  const turned = rotateNearest(big, degrees, { x: pivot.x * factor, y: pivot.y * factor });
  return quantize(turned, palette, { width, height });
}

/** One rotated frame of a master, in the palette. `pivot` is in master pixels (see rotateNearest). */
export const rotsprite = (image, palette, degrees, pivot) =>
  turnScaled(scaleUp(image), image, palette, degrees, pivot);

/** A row of frames, one per angle, each the master turned by that angle. */
export function rotateFrames(image, palette, angles, pivot) {
  const { width, height } = image;
  const out = { width: width * angles.length, height, data: new Uint8Array(width * angles.length * height * 4) };
  const big = scaleUp(image);
  angles.forEach((degrees, index) => {
    const frame = turnScaled(big, image, palette, degrees, pivot);
    for (let y = 0; y < height; y++) {
      out.data.set(frame.data.subarray(y * width * 4, (y + 1) * width * 4), (y * out.width + index * width) * 4);
    }
  });
  return out;
}
