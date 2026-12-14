// CLI: `pnpm -C ui art:build` assembles the approved sheets into
// ui/src/assets/sprites/ and writes manifest.json beside them.
//
// Per sheet the winner is `retouched/<name>.png`, else `generated/<name>.png`.
// Only sheets whose winner matches the maintainer's approval in review.json are
// integrated; the others are listed as pending and the UI keeps its CSS
// stand-ins for them.
//
// It also writes the app icon files into src-tauri/icons/ once the icon
// masters are approved (icon.mjs); while they are pending it leaves the
// existing icons alone.
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { buildIcon, describeIcon } from "./icon.mjs";
import { readLayout } from "./layout.mjs";
import { pixelHash, readPng } from "./png.mjs";
import { SHEETS } from "./sheets/index.mjs";
import {
  CHANGED,
  MANIFEST,
  baseFile,
  defaultDirs,
  expectedSize,
  isMain,
  pendingReason,
  readReview,
  resolveSheet,
} from "./workspace.mjs";

/** Whether a retouch was started from a generated sheet that has changed since. */
function retouchIsOld(name, dirs, winner) {
  const [base, generated] = [baseFile(dirs, name), join(dirs.generated, `${name}.png`)];
  if (winner?.source !== "retouched" || !existsSync(base) || !existsSync(generated)) return false;
  return readFileSync(base, "utf8").trim() !== pixelHash(readPng(generated));
}

/**
 * The status of a sheet: approved (integrated), pending (waiting for the
 * maintainer) or stale (approved, then its pixels or its base changed).
 */
function statusOf(name, winner, reason, oldRetouch) {
  if (reason === CHANGED) return { name, state: "stale", detail: reason };
  if (reason) return { name, state: "pending", detail: reason };
  if (oldRetouch) {
    return { name, state: "stale", detail: "the retouch started from an older generated sheet" };
  }
  return { name, state: "approved", detail: winner.source };
}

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
  const statuses = [];
  for (const sheet of sheets) {
    const winner = resolveSheet(sheet.name, dirs);
    const reason = pendingReason(winner, review[sheet.name], expectedSize(sheet, layout));
    statuses.push(statusOf(sheet.name, winner, reason, retouchIsOld(sheet.name, dirs, winner)));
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
  return { integrated, pending, statuses, manifest };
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

/** One line per sheet and a count, for the console. */
export function describePlan({ statuses }) {
  const count = (wanted) => statuses.filter(({ state }) => state === wanted).length;
  return [
    ...statuses.map(({ name, state, detail }) =>
      state === "approved" ? `approved ${name} (${detail})` : `${state} ${name}: ${detail}`,
    ),
    `${count("approved")} approved, ${count("pending")} pending, ${count("stale")} stale`,
  ];
}

if (isMain(import.meta.url)) {
  for (const line of describePlan(buildSprites())) console.log(line);
  console.log(describeIcon(buildIcon()));
}
