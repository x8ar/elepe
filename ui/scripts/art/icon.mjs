// The app icon: six hand-drawn masters and the sizes derived from them.
//
// Pixel art must not be resampled, so every size is either a master drawn at
// that size or an exact whole-number nearest-neighbour upscale of one. This is
// why `tauri icon`, which scales one large source down, is not used.
//
// The six masters are approved together as one unit named `icon` in
// review.json. `art:build` writes the Tauri icon files only from approved
// masters; until then the icons already in src-tauri/icons/ stay as they are.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { decodeIco, encodeIco } from "./ico.mjs";
import { loadPalette } from "./palette.mjs";
import { pixelHash, readPng, writePng } from "./png.mjs";
import { defaultDirs, paletteProblem, pngFiles, readReview, writeReview } from "./workspace.mjs";

/** The name of the icon in review.json and on the art:approve command line. */
export const ICON = "icon";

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

const masterFile = (size) => `icon-${size}.png`;

/** How messages name the Tauri icon folder, whatever folder the tests use. */
const OUTPUTS = "src-tauri/icons";

/**
 * Reads the masters and lists what is wrong with them: a missing master, a
 * master of the wrong size, one outside the palette, or a PNG that is not a
 * master. `masters` holds the valid ones, keyed by size.
 * @param {import("./workspace.mjs").Dirs} dirs
 * @param {any} palette
 */
export function readMasters(dirs, palette) {
  /** @type {Map<number, import("./workspace.mjs").Image>} */
  const masters = new Map();
  const problems = [];
  for (const size of MASTER_SIZES) {
    const name = masterFile(size);
    const file = join(dirs.icon, name);
    if (!existsSync(file)) {
      problems.push(`icon/${name} is missing`);
      continue;
    }
    const image = readPng(file);
    if (image.width !== size || image.height !== size) {
      problems.push(`icon/${name} is ${image.width}x${image.height} but must be ${size}x${size}`);
      continue;
    }
    const offPalette = paletteProblem(image, palette);
    if (offPalette) {
      problems.push(`icon/${name}: ${offPalette}`);
      continue;
    }
    masters.set(size, image);
  }
  const expected = new Set(MASTER_SIZES.map(masterFile));
  for (const file of pngFiles(dirs.icon)) {
    if (!expected.has(file)) problems.push(`icon/${file} is not an icon master`);
  }
  return { masters, problems };
}

/**
 * SHA-256 (hex) over the pixel hashes of the masters in size order: the value
 * art:approve records, so editing any master drops the icon back to pending.
 * @param {Map<number, import("./workspace.mjs").Image>} masters
 */
export function iconHash(masters) {
  const hash = createHash("sha256");
  for (const size of MASTER_SIZES) {
    const master = masters.get(size);
    if (!master) throw new Error(`icon: the ${size} px master is missing`);
    hash.update(`${size}:${pixelHash(master)}\n`);
  }
  return hash.digest("hex");
}

/**
 * Whether the icon can be built: `approved` when the masters are valid and
 * match the approval in review.json, else `pending` with a reason.
 * @param {{ dirs?: import("./workspace.mjs").Dirs, palette?: any }} [options]
 */
export function iconStatus({ dirs = defaultDirs(), palette = loadPalette() } = {}) {
  const { masters, problems } = readMasters(dirs, palette);
  if (problems.length > 0) {
    return { state: "pending", reason: "the masters have problems: run art:check", problems };
  }
  const hash = iconHash(masters);
  const approval = readReview(dirs)[ICON];
  if (!approval) return { state: "pending", reason: "not approved", masters, hash };
  if (approval.sha256 !== hash) {
    return { state: "pending", reason: "changed since it was approved", masters, hash };
  }
  return { state: "approved", reason: null, masters, hash };
}

/** The content of an .ico that matters: entry sizes and pixels, in order. */
const icoPixels = (buffer) =>
  decodeIco(buffer)
    .map(({ width, image }) => `${width}:${pixelHash(image)}`)
    .join(",");

/** True when the file exists and holds these pixels (compared as pixels, not bytes). */
function holds(file, expected) {
  if (!existsSync(file)) return false;
  try {
    return Buffer.isBuffer(expected)
      ? icoPixels(readFileSync(file)) === icoPixels(expected)
      : pixelHash(readPng(file)) === pixelHash(expected);
  } catch {
    return false; // not a PNG, or an .ico with BMP entries: not ours
  }
}

/**
 * The icon's problems for art:check. A pending icon is fine as long as no
 * output in src-tauri/icons/ was built from the unapproved masters; an
 * approved icon needs every output present and up to date.
 * @param {{ dirs?: import("./workspace.mjs").Dirs, palette?: any }} [options]
 */
export function iconProblems({ dirs = defaultDirs(), palette = loadPalette() } = {}) {
  const status = iconStatus({ dirs, palette });
  if (status.problems) return status.problems;
  if (status.reason === "changed since it was approved") {
    return [`${ICON} changed since it was approved: run art:approve ${ICON}, then art:build`];
  }
  const outputs = Object.entries(iconOutputs(status.masters));
  if (status.state === "pending") {
    return outputs
      .filter(([file, expected]) => holds(join(dirs.tauriIcons, file), expected))
      .map(([file]) => `${OUTPUTS}/${file} is built from the icon masters without a matching approval`);
  }
  return outputs.flatMap(([file, expected]) => {
    const path = join(dirs.tauriIcons, file);
    if (!existsSync(path)) return [`${OUTPUTS}/${file} is missing: run art:build`];
    return holds(path, expected) ? [] : [`${OUTPUTS}/${file} is out of date: run art:build`];
  });
}

/**
 * Approves the current masters (art:approve icon). Refuses invalid masters.
 * @param {{ dirs?: import("./workspace.mjs").Dirs, palette?: any, today?: string }} [options]
 */
export function approveIcon({
  dirs = defaultDirs(),
  palette = loadPalette(),
  today = new Date().toISOString().slice(0, 10),
} = {}) {
  const { masters, problems } = readMasters(dirs, palette);
  if (problems.length > 0) throw new Error(problems.join("; "));
  const approval = { sha256: iconHash(masters), date: today };
  writeReview(dirs, { ...readReview(dirs), [ICON]: approval });
  return { name: ICON, source: ICON, ...approval };
}

/**
 * Writes icon.ico and the Tauri PNGs when the icon is approved; otherwise
 * touches nothing. Returns the status.
 * @param {{ dirs?: import("./workspace.mjs").Dirs, palette?: any }} [options]
 */
export function buildIcon({ dirs = defaultDirs(), palette = loadPalette() } = {}) {
  const status = iconStatus({ dirs, palette });
  if (status.state !== "approved") return status;
  mkdirSync(dirs.tauriIcons, { recursive: true });
  for (const [file, output] of Object.entries(iconOutputs(status.masters))) {
    const path = join(dirs.tauriIcons, file);
    if (Buffer.isBuffer(output)) writeFileSync(path, output);
    else writePng(path, output);
  }
  return status;
}

/** One line for the console, like describePlan for the sheets. */
export const describeIcon = ({ state, reason }) =>
  state === "approved" ? `integrated ${ICON}` : `pending ${ICON}: ${reason}`;
