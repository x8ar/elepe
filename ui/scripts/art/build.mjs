// CLI: `pnpm -C ui art:build` assembles the approved sheets into
// ui/src/assets/sprites/ and writes manifest.json beside them.
//
// Per sheet the winner is `retouched/<name>.png`, else `generated/<name>.png`.
// Only sheets whose winner matches the user's approval in review.json are
// integrated; the others are listed as pending and the UI keeps its CSS
// stand-ins for them.
//
// It also writes the app icon files into src-tauri/icons/ once the icon
// masters are approved (icon.mjs); while they are pending it leaves the
// existing icons alone.
import { copyFileSync, mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { buildIcon, describeIcon } from "./icon.mjs";
import { readLayout } from "./layout.mjs";
import { SHEETS } from "./sheets/index.mjs";
import {
  MANIFEST,
  defaultDirs,
  expectedSize,
  isMain,
  pendingReason,
  readReview,
  resolveSheet,
} from "./workspace.mjs";

/**
 * Decides what is integrated, without touching the disk.
 * @param {{
 *   dirs?: import("./workspace.mjs").Dirs,
 *   sheets?: import("./workspace.mjs").Sheet[],
 *   layout?: any,
 * }} [options]
 */
export function planBuild({ dirs = defaultDirs(), sheets = SHEETS, layout = readLayout() } = {}) {
  const review = readReview(dirs);
  const integrated = [];
  const pending = [];
  for (const sheet of sheets) {
    const winner = resolveSheet(sheet.name, dirs);
    const reason = pendingReason(winner, review[sheet.name], expectedSize(sheet, layout));
    if (reason) pending.push({ name: sheet.name, reason });
    else integrated.push({ name: sheet.name, winner, sheet });
  }
  const entries = integrated.map(({ name, sheet }) => {
    const { w, h } = sheet.frame(layout);
    return [name, { frame: { w, h }, count: sheet.count, anchor: sheet.anchor(layout) }];
  });
  const manifest = {
    size: layout.size,
    sheets: Object.fromEntries(entries.sort(([a], [b]) => a.localeCompare(b))),
  };
  return { integrated, pending, manifest };
}

/** The exact text of manifest.json. */
export const manifestText = (manifest) => `${JSON.stringify(manifest, null, 2)}\n`;

/**
 * Assembles the sprites folder: the winners, the manifest, nothing else.
 * @param {Parameters<typeof planBuild>[0]} [options]
 */
export function buildSprites(options) {
  const plan = planBuild(options);
  const { sprites } = options?.dirs ?? defaultDirs();
  mkdirSync(sprites, { recursive: true });
  const keep = new Set(plan.integrated.map(({ name }) => `${name}.png`));
  for (const file of readdirSync(sprites)) {
    if (file.endsWith(".png") && !keep.has(file)) rmSync(join(sprites, file));
  }
  for (const { name, winner } of plan.integrated) {
    copyFileSync(winner.file, join(sprites, `${name}.png`));
  }
  writeFileSync(join(sprites, MANIFEST), manifestText(plan.manifest));
  return plan;
}

/** One line per sheet, for the console. */
export const describePlan = ({ integrated, pending }) => [
  ...integrated.map(({ name, winner }) => `integrated ${name} (${winner.source})`),
  ...pending.map(({ name, reason }) => `pending ${name}: ${reason}`),
];

if (isMain(import.meta.url)) {
  for (const line of describePlan(buildSprites())) console.log(line);
  console.log(describeIcon(buildIcon()));
}
