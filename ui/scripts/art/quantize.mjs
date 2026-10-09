// Turns an AI reference or any full-colour image into a four-tone draft:
// box downscale, then snap every pixel to the nearest tone by brightness.
// The draft is a starting point for hand retouching, not a finished sheet.
import { snapTone } from "./palette.mjs";

/**
 * Averages blocks of source pixels down to `width` x `height`. Colours are
 * weighted by alpha, so transparent pixels do not darken their neighbours.
 * With a non-integer ratio, edge pixels count in both blocks they touch.
 */
export function boxDownscale(image, width, height) {
  if (width > image.width || height > image.height) {
    throw new Error(`cannot enlarge ${image.width}x${image.height} to ${width}x${height}`);
  }
  const data = new Uint8Array(width * height * 4);
  for (let ty = 0; ty < height; ty++) {
    for (let tx = 0; tx < width; tx++) {
      const x0 = Math.floor((tx * image.width) / width);
      const x1 = Math.ceil(((tx + 1) * image.width) / width);
      const y0 = Math.floor((ty * image.height) / height);
      const y1 = Math.ceil(((ty + 1) * image.height) / height);
      const sum = [0, 0, 0];
      let alpha = 0;
      for (let y = y0; y < y1; y++) {
        for (let x = x0; x < x1; x++) {
          const i = (y * image.width + x) * 4;
          const a = image.data[i + 3];
          for (let c = 0; c < 3; c++) sum[c] += image.data[i + c] * a;
          alpha += a;
        }
      }
      if (alpha === 0) continue;
      const o = (ty * width + tx) * 4;
      for (let c = 0; c < 3; c++) data[o + c] = Math.round(sum[c] / alpha);
      data[o + 3] = Math.round(alpha / ((x1 - x0) * (y1 - y0)));
    }
  }
  return { width, height, data };
}

/**
 * Downscales to `width` x `height` and snaps every pixel to a palette tone.
 * Pixels with alpha below `alphaCutoff` become fully transparent, the rest
 * fully opaque, so the result passes the palette check.
 */
export function quantize(image, palette, { width, height, alphaCutoff = 128 }) {
  const small = boxDownscale(image, width, height);
  const data = new Uint8Array(small.data.length);
  for (let i = 0; i < data.length; i += 4) {
    if (small.data[i + 3] < alphaCutoff) continue;
    const [r, g, b] = small.data.subarray(i, i + 3);
    data.set([...palette[snapTone(r, g, b, palette)].rgb, 255], i);
  }
  return { width, height, data };
}
