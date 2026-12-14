// A small Windows .ico encoder and decoder for the app icon.
//
// The file is an ICONDIR header (6 bytes), one ICONDIRENTRY (16 bytes) per
// image, then the images as whole PNG files back to back. Windows Vista and
// later read PNG entries at every size, so no BMP variant is written. A
// width or height of 256 is stored as 0, the format's only way to say 256.
import { decodePng, encodePng } from "./png.mjs";

const HEADER = 6;
const ENTRY = 16;
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/** The size byte of an entry: 1 to 255 as is, 256 as 0. */
const sizeByte = (size) => (size === 256 ? 0 : size);

/**
 * Encodes square images (1 to 256 px) as one .ico, entries in the given order.
 * @param {import("./workspace.mjs").Image[]} images
 * @returns {Buffer}
 */
export function encodeIco(images) {
  if (images.length === 0) throw new Error("ico: needs at least one image");
  for (const { width, height } of images) {
    if (width !== height) throw new Error(`ico: ${width}x${height} is not square`);
    if (width < 1 || width > 256) throw new Error(`ico: ${width}x${height} is not 1 to 256 px`);
  }
  const payloads = images.map(encodePng);
  const directory = Buffer.alloc(HEADER + ENTRY * images.length);
  directory.writeUInt16LE(0, 0); // reserved
  directory.writeUInt16LE(1, 2); // 1 = icon (2 would be a cursor)
  directory.writeUInt16LE(images.length, 4);

  let offset = directory.length;
  images.forEach(({ width }, n) => {
    const at = HEADER + ENTRY * n;
    directory.writeUInt8(sizeByte(width), at);
    directory.writeUInt8(sizeByte(width), at + 1);
    directory.writeUInt8(0, at + 2); // colour count: 0 for true colour
    directory.writeUInt8(0, at + 3); // reserved
    directory.writeUInt16LE(1, at + 4); // colour planes
    directory.writeUInt16LE(32, at + 6); // bits per pixel
    directory.writeUInt32LE(payloads[n].length, at + 8);
    directory.writeUInt32LE(offset, at + 12);
    offset += payloads[n].length;
  });
  return Buffer.concat([directory, ...payloads]);
}

/**
 * Decodes an .ico written with PNG entries into `[{ width, height, image }]`,
 * in file order. Throws on anything else (BMP entries included).
 * @param {Buffer} buffer
 */
export function decodeIco(buffer) {
  if (buffer.length < HEADER || buffer.readUInt16LE(0) !== 0 || buffer.readUInt16LE(2) !== 1) {
    throw new Error("ico: not an icon file");
  }
  const count = buffer.readUInt16LE(4);
  if (buffer.length < HEADER + ENTRY * count) throw new Error("ico: truncated directory");
  return Array.from({ length: count }, (_, n) => {
    const at = HEADER + ENTRY * n;
    const width = buffer.readUInt8(at) || 256;
    const height = buffer.readUInt8(at + 1) || 256;
    const size = buffer.readUInt32LE(at + 8);
    const offset = buffer.readUInt32LE(at + 12);
    const payload = buffer.subarray(offset, offset + size);
    if (payload.length !== size || !PNG_SIGNATURE.every((byte, i) => payload[i] === byte)) {
      throw new Error(`ico: entry ${n} (${width}x${height}) is not a PNG`);
    }
    const image = decodePng(payload);
    if (image.width !== width || image.height !== height) {
      throw new Error(`ico: entry ${n} says ${width}x${height} but holds ${image.width}x${image.height}`);
    }
    return { width, height, image };
  });
}
