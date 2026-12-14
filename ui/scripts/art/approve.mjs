// CLI: `pnpm -C ui art:approve <sheet> [--rebase]` records that the maintainer
// has reviewed a sheet: the SHA-256 of its pixels and the date go to
// design/art/review.json, and `art:build` then integrates it. It runs only on
// the maintainer's explicit instruction, never on an agent's initiative; CI
// refuses any integrated sheet without a matching approval.
// `art:approve icon` approves the six app icon masters as one unit (icon.mjs).
//
// A retouched sheet also records the generated sheet it started from
// (`retouched/<sheet>.base.sha256`). If the generator has changed since,
// the retouch is stale and is refused until `--rebase` says it was reviewed
// against the new generated sheet.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { ICON, approveIcon } from "./icon.mjs";
import { readLayout } from "./layout.mjs";
import { loadPalette } from "./palette.mjs";
import { pixelHash, readPng } from "./png.mjs";
import { SHEETS } from "./sheets/index.mjs";
import {
  baseFile,
  defaultDirs,
  expectedSize,
  isMain,
  paletteProblem,
  readReview,
  resolveSheet,
  sizeProblem,
  writeReview,
} from "./workspace.mjs";

/** Records the generated sheet a retouch starts from, or refuses a stale retouch. */
function recordBase(name, dirs, rebase) {
  const generated = join(dirs.generated, `${name}.png`);
  if (!existsSync(generated)) return;
  const current = pixelHash(readPng(generated));
  const file = baseFile(dirs, name);
  if (existsSync(file) && !rebase) {
    if (readFileSync(file, "utf8").trim() === current) return;
    throw new Error(
      `${name} is a stale retouch: generated/${name}.png changed since the retouch was started. ` +
        `Review the retouch against it, then run art:approve ${name} --rebase`,
    );
  }
  writeFileSync(file, `${current}\n`);
}

/**
 * Approves the current pixels of a sheet.
 * @param {string} name
 * @param {{
 *   dirs?: import("./workspace.mjs").Dirs,
 *   sheets?: import("./workspace.mjs").Sheet[],
 *   layout?: any,
 *   palette?: any,
 *   today?: string,
 *   rebase?: boolean,
 * }} [options]
 */
export function approveSheet(
  name,
  {
    dirs = defaultDirs(),
    sheets = SHEETS,
    layout = readLayout(),
    palette = loadPalette(),
    today = new Date().toISOString().slice(0, 10),
    rebase = false,
  } = {},
) {
  if (name === ICON) return approveIcon({ dirs, palette, today });
  const sheet = sheets.find((candidate) => candidate.name === name);
  if (!sheet) {
    const names = [...sheets.map((s) => s.name), ICON].join(", ");
    throw new Error(`unknown sheet "${name}"; sheets: ${names}`);
  }
  const winner = resolveSheet(name, dirs);
  if (!winner) throw new Error(`${name} has no PNG yet: run art:gen or export one to retouched/`);
  const wrongSize = sizeProblem(winner.image, expectedSize(sheet, layout));
  if (wrongSize) throw new Error(`${name} ${wrongSize}`);
  const offPalette = paletteProblem(winner.image, palette);
  if (offPalette) throw new Error(`${name}.png: ${offPalette}`);

  if (winner.source === "retouched") recordBase(name, dirs, rebase);
  const approval = { sha256: winner.hash, date: today };
  writeReview(dirs, { ...readReview(dirs), [name]: approval });
  return { name, source: winner.source, ...approval };
}

if (isMain(import.meta.url)) {
  const [name] = process.argv.slice(2).filter((arg) => !arg.startsWith("--"));
  if (!name) {
    console.error("usage: pnpm -C ui art:approve <sheet|icon> [--rebase]");
    process.exit(1);
  }
  try {
    const { source, sha256, date } = approveSheet(name, {
      rebase: process.argv.includes("--rebase"),
    });
    console.log(`approved ${name} (${source}) ${sha256.slice(0, 12)} on ${date}`);
  } catch (error) {
    console.error(`art:approve: ${error.message}`);
    process.exit(1);
  }
}
