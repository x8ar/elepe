// PNG input and output for the art tooling, on top of `pngjs`.
//
// An image is `{ width, height, data }` with `data` a Uint8Array of RGBA
// bytes, row by row. Every art script speaks this one shape.
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";

import { PNG } from "pngjs";

// Fixed encoder settings so the same pixels always give the same file.
const ENCODE_OPTIONS = { colorType: 6, deflateLevel: 9 };

/** Decodes PNG bytes into an image. */
export function decodePng(buffer) {
  const png = PNG.sync.read(buffer);
  return { width: png.width, height: png.height, data: new Uint8Array(png.data) };
}

/** Encodes an image as PNG bytes. */
export function encodePng({ width, height, data }) {
  const png = new PNG({ width, height });
  png.data = Buffer.from(data);
  return PNG.sync.write(png, ENCODE_OPTIONS);
}

export const readPng = (path) => decodePng(readFileSync(path));

export const writePng = (path, image) => writeFileSync(path, encodePng(image));

/**
 * SHA-256 of an image's pixels (hex).
 *
 * Hashing pixels, not file bytes, keeps the comparison stable across zlib
 * versions and editors that re-encode a PNG. Fully transparent pixels count
 * as one value whatever their colour channels hold.
 */
export function pixelHash({ width, height, data }) {
  const canonical = new Uint8Array(data);
  for (let i = 0; i < canonical.length; i += 4) {
    if (canonical[i + 3] === 0) canonical.fill(0, i, i + 3);
  }
  return createHash("sha256").update(`${width}x${height}:`).update(canonical).digest("hex");
}
