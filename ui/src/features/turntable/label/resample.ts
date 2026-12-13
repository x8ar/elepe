/**
 * Pillow's BILINEAR resample, bit-exact: a port of `Resample.c` (`ImagingResample`,
 * `precompute_coeffs`, `normalize_coeffs_8bpc`, the 8 bits per channel passes).
 *
 * Why it exists: the label palette was tuned on covers resized with Pillow, and a canvas
 * `drawImage` downscale gives other bytes, enough to change the clusters. Reading the cover at its
 * natural size and resampling it here gives the same 64 x 64 pixels everywhere.
 *
 * Separable: a horizontal pass into a uint8 intermediate, then a vertical pass; a pass whose input
 * and output sizes are equal is skipped. The four channels are resampled independently with the
 * same coefficients. Pillow resamples RGBA through premultiplied alpha; for an opaque cover (a
 * JPEG, alpha 255) that is the identity, so the result equals Pillow's. A translucent image is not
 * alpha-weighted here, so it may differ from Pillow's; a fully transparent one stays transparent.
 */

/** Bits of the fixed-point coefficients: 32 - 8 - 2, as in Pillow. */
const PRECISION_BITS = 22;
const ONE = 2 ** PRECISION_BITS;
const CHANNELS = 4;

/** The triangle filter. */
function bilinear(x: number): number {
  const distance = Math.abs(x);
  return distance < 1 ? 1 - distance : 0;
}

/** The input taps of every output index along one axis. */
interface Taps {
  /** First input index of each output index. */
  start: Int32Array;
  /** The fixed-point weights of each output index, in input order. */
  weights: Int32Array[];
}

function precomputeTaps(inSize: number, outSize: number): Taps {
  const scale = inSize / outSize;
  const filterScale = Math.max(scale, 1);
  const support = filterScale; // the filter's own support is 1
  const ss = 1 / filterScale;
  const start = new Int32Array(outSize);
  const weights: Int32Array[] = [];
  for (let out = 0; out < outSize; out++) {
    const center = (out + 0.5) * scale;
    const min = Math.max(Math.trunc(center - support + 0.5), 0);
    const max = Math.min(Math.trunc(center + support + 0.5), inSize) - min;
    const k = new Float64Array(max);
    let total = 0;
    for (let x = 0; x < max; x++) {
      const w = bilinear((x + min - center + 0.5) * ss);
      k[x] = w;
      total += w;
    }
    const fixed = new Int32Array(max);
    for (let x = 0; x < max; x++) {
      const w = total !== 0 ? (k[x] ?? 0) / total : (k[x] ?? 0);
      fixed[x] = Math.trunc(w < 0 ? -0.5 + w * ONE : 0.5 + w * ONE);
    }
    start[out] = min;
    weights.push(fixed);
  }
  return { start, weights };
}

/** One pass along x (`horizontal`) or y. Sums stay below 2^31, so Number arithmetic is exact. */
function pass(
  source: Uint8ClampedArray,
  width: number,
  height: number,
  outSize: number,
  horizontal: boolean,
): Uint8ClampedArray {
  const taps = precomputeTaps(horizontal ? width : height, outSize);
  const outWidth = horizontal ? outSize : width;
  const outHeight = horizontal ? height : outSize;
  const out = new Uint8ClampedArray(outWidth * outHeight * CHANNELS);
  // Step, in bytes, between two taps along the axis being resampled.
  const step = (horizontal ? 1 : width) * CHANNELS;
  for (let y = 0; y < outHeight; y++) {
    for (let x = 0; x < outWidth; x++) {
      const along = horizontal ? x : y;
      const first = taps.start[along] ?? 0;
      const w = taps.weights[along] ?? new Int32Array(0);
      const origin = (horizontal ? y * width + first : first * width + x) * CHANNELS;
      for (let c = 0; c < CHANNELS; c++) {
        let sum = ONE / 2;
        for (let t = 0; t < w.length; t++) {
          sum += (source[origin + t * step + c] ?? 0) * (w[t] ?? 0);
        }
        // `sum >> 22` of a non-negative sum, clamped by the typed array.
        out[(y * outWidth + x) * CHANNELS + c] = Math.floor(sum / ONE);
      }
    }
  }
  return out;
}

/**
 * Resamples RGBA pixels of `width` x `height` to `outWidth` x `outHeight`, like Pillow's
 * `Image.resize((outWidth, outHeight), Image.BILINEAR)`. Always returns a new array.
 */
export function resample(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  outWidth: number,
  outHeight: number,
): Uint8ClampedArray {
  let pixels = data;
  if (width !== outWidth) pixels = pass(pixels, width, height, outWidth, true);
  if (height !== outHeight) pixels = pass(pixels, outWidth, height, outHeight, false);
  return pixels === data ? data.slice() : pixels;
}
