// The app icon: six hand-drawn masters and the sizes derived from them.
//
// Pixel art must not be resampled, so every size is either a master drawn at
// that size or an exact whole-number nearest-neighbour upscale of one. This is
// why `tauri icon`, which scales one large source down, is not used.
import { encodeIco } from "./ico.mjs";

/** The sizes drawn by hand (`design/art/icon/icon-<size>.png`). */
export const MASTER_SIZES = [16, 20, 24, 30, 32, 36];

/** Every icon size, with the master it comes from and the whole factor applied. */
export const ICON_PLAN = [
  ...MASTER_SIZES.map((size) => ({ size, master: size, factor: 1 })),
  { size: 40, master: 20, factor: 2 },
  { size: 48, master: 24, factor: 2 },
  { size: 60, master: 30, factor: 2 },
  { size: 64, master: 32, factor: 2 },
  { size: 72, master: 36, factor: 2 },
  { size: 96, master: 32, factor: 3 },
  { size: 128, master: 32, factor: 4 },
  { size: 256, master: 32, factor: 8 },
];

/**
 * The entries of `icon.ico`, in file order. 32 comes first because Tauri
 * takes the first entry as the default window icon; Windows itself picks the
 * best size for each place (title bar, taskbar, Explorer) from the rest.
 */
export const ICO_SIZES = [32, 16, 20, 24, 30, 36, 40, 48, 60, 64, 72, 96, 256];

/** The PNGs written next to `icon.ico` and listed in `tauri.conf.json`, with their size. */
export const TAURI_PNGS = { "32x32.png": 32, "128x128.png": 128, "icon.png": 256 };

/** The .ico file name in `src-tauri/icons/`. */
export const ICO_FILE = "icon.ico";

/**
 * Nearest-neighbour upscale by a whole factor: every pixel becomes a
 * factor x factor block, so no colour is added.
 * @param {import("./workspace.mjs").Image} image
 * @param {number} factor
 * @returns {import("./workspace.mjs").Image}
 */
export function upscale({ width, height, data }, factor) {
  if (!Number.isInteger(factor) || factor < 1) {
    throw new Error(`upscale: the factor must be a whole number of at least 1, got ${factor}`);
  }
  const out = new Uint8Array(width * factor * height * factor * 4);
  const rowBytes = width * factor * 4;
  for (let y = 0; y < height; y++) {
    const row = new Uint8Array(rowBytes);
    for (let x = 0; x < width; x++) {
      const pixel = data.subarray((y * width + x) * 4, (y * width + x) * 4 + 4);
      for (let k = 0; k < factor; k++) row.set(pixel, (x * factor + k) * 4);
    }
    for (let k = 0; k < factor; k++) out.set(row, (y * factor + k) * rowBytes);
  }
  return { width: width * factor, height: height * factor, data: out };
}

/**
 * Every planned size, from the masters.
 * @param {Map<number, import("./workspace.mjs").Image>} masters keyed by size
 * @returns {Map<number, import("./workspace.mjs").Image>}
 */
export function iconImages(masters) {
  return new Map(
    ICON_PLAN.map(({ size, master, factor }) => {
      const source = masters.get(master);
      if (!source) throw new Error(`icon: the ${master} px master is missing`);
      return [size, upscale(source, factor)];
    }),
  );
}

/**
 * The files of `src-tauri/icons/`: `icon.ico` as bytes, the PNGs as images.
 * @param {Map<number, import("./workspace.mjs").Image>} masters keyed by size
 * @returns {Record<string, any>}
 */
export function iconOutputs(masters) {
  const images = iconImages(masters);
  const pngs = Object.entries(TAURI_PNGS).map(([file, size]) => [file, images.get(size)]);
  return {
    [ICO_FILE]: encodeIco(ICO_SIZES.map((size) => images.get(size))),
    ...Object.fromEntries(pngs),
  };
}
