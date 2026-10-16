// Where the art lives and how a sheet is resolved, shared by build, approve,
// check and the mockup (design.md, "File layout" and "Retouch precedence").
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { findViolations } from "./palette.mjs";
import { pixelHash, readPng } from "./png.mjs";

/** The assembled-sprites description written next to the sprites. */
export const MANIFEST = "manifest.json";

/**
 * @typedef {object} Dirs
 * @property {string} generated
 * @property {string} retouched
 * @property {string} review
 * @property {string} sprites
 * @property {string} icon the hand-drawn icon masters
 * @property {string} tauriIcons the icon files Tauri bundles
 */

/**
 * @typedef {{ width: number, height: number, data: Uint8Array }} Image
 */

/**
 * What the tooling needs from a sheet generator (see sheets/index.mjs).
 * @typedef {object} Sheet
 * @property {string} name
 * @property {number} count
 * @property {(layout: any) => { w: number, h: number }} frame
 * @property {(layout: any) => { x: number, y: number }} anchor
 * @property {(layout: any, palette: any, dirs?: Dirs) => Image} generate
 */

const here = (path) => fileURLToPath(new URL(path, import.meta.url));

/** The folders of the repository's art workspace; tests pass temporary ones. */
export const defaultDirs = () => ({
  generated: here("../../../design/art/generated"),
  retouched: here("../../../design/art/retouched"),
  review: here("../../../design/art/review.json"),
  sprites: here("../../src/assets/sprites"),
  icon: here("../../../design/art/icon"),
  tauriIcons: here("../../../src-tauri/icons"),
});

/** The size a sheet's PNG must have: `count` frames of `frame` in a row. */
export function expectedSize(sheet, layout) {
  const { w, h } = sheet.frame(layout);
  return { width: w * sheet.count, height: h };
}

/**
 * The PNG that stands for a sheet: `retouched/<name>.png` wins over
 * `generated/<name>.png`. Returns null when neither exists.
 */
export function resolveSheet(name, dirs) {
  for (const source of ["retouched", "generated"]) {
    const file = join(dirs[source], `${name}.png`);
    if (existsSync(file)) {
      const image = readPng(file);
      return { source, file, image, hash: pixelHash(image) };
    }
  }
  return null;
}

/** The approvals: `{ [sheet]: { sha256, date } }` (none when the file is missing). */
export function readReview(dirs) {
  if (!existsSync(dirs.review)) return {};
  return JSON.parse(readFileSync(dirs.review, "utf8")).sheets ?? {};
}

export function writeReview(dirs, approvals) {
  const byName = ([a], [b]) => a.localeCompare(b);
  const sorted = Object.fromEntries(Object.entries(approvals).sort(byName));
  writeFileSync(dirs.review, `${JSON.stringify({ sheets: sorted }, null, 2)}\n`);
}

/** Names the problem when an image is not the size the layout expects, else null. */
export function sizeProblem({ width, height }, expected) {
  if (width === expected.width && height === expected.height) return null;
  return `is ${width}x${height} but the layout expects ${expected.width}x${expected.height}`;
}

/** Counts the pixels that break the palette rule, or null when there are none. */
export function paletteProblem(image, palette) {
  const found = findViolations(image, palette);
  if (found.length === 0) return null;
  const { x, y, reason } = found[0];
  const count = `${found.length} ${found.length === 1 ? "pixel" : "pixels"}`;
  return `${count} outside the palette (first: ${reason} at ${x},${y})`;
}

/** The file that records which generated sheet a retouch started from. */
export const baseFile = (dirs, name) => join(dirs.retouched, `${name}.base.sha256`);

/** The PNG file names in a folder (none when the folder does not exist), sorted. */
export const pngFiles = (dir) =>
  existsSync(dir) ? readdirSync(dir).filter((file) => file.endsWith(".png")).sort() : [];

/** The reason of a sheet that was approved and then changed. */
export const CHANGED = "changed since it was approved";

/**
 * Why a sheet cannot be integrated yet, or null when it can: it needs a PNG
 * of the right size whose pixels are the ones the user approved.
 */
export function pendingReason(winner, approval, expected) {
  if (!winner) return "no PNG yet";
  const wrongSize = sizeProblem(winner.image, expected);
  if (wrongSize) return wrongSize;
  if (!approval) return "not approved";
  return approval.sha256 === winner.hash ? null : CHANGED;
}

/** True when this file is the script that node was started with. */
export const isMain = (moduleUrl) =>
  process.argv[1] !== undefined && fileURLToPath(moduleUrl) === resolve(process.argv[1]);
