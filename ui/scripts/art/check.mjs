// CLI: `pnpm -C ui art:check` (CI) fails when the art workspace is not
// consistent:
//  - a PNG under retouched/, generated/ or the sprites breaks the palette
//    (only the four tones or full transparency are allowed)
//  - regenerating does not reproduce generated/
//  - a retouch is stale: its generated sheet changed after it was started
//  - the assembled sprites or manifest are out of date
//  - a sprite is integrated without a matching approval in review.json
//  - an app icon master is missing, the wrong size or outside the palette, or
//    the files in src-tauri/icons/ do not match the approved masters (see
//    icon.mjs; while the icon is pending, the existing icons are left alone)
// Sheets are compared by pixel hash, not by file bytes (see png.mjs).
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { manifestText, planBuild } from "./build.mjs";
import { describeIcon, iconProblems, iconStatus } from "./icon.mjs";
import { readLayout } from "./layout.mjs";
import { loadPalette } from "./palette.mjs";
import { pixelHash, readPng } from "./png.mjs";
import { SHEETS } from "./sheets/index.mjs";
import {
  MANIFEST,
  baseFile,
  defaultDirs,
  expectedSize,
  isMain,
  paletteProblem,
  pngFiles,
  resolveSheet,
  sizeProblem,
} from "./workspace.mjs";

/**
 * Returns the problems of the art workspace as messages (none means it is fine).
 * @param {{
 *   dirs?: import("./workspace.mjs").Dirs,
 *   sheets?: import("./workspace.mjs").Sheet[],
 *   layout?: any,
 *   palette?: any,
 * }} [options]
 */
export function checkArt({
  dirs = defaultDirs(),
  sheets = SHEETS,
  layout = readLayout(),
  palette = loadPalette(),
} = {}) {
  const problems = [];

  for (const folder of ["generated", "retouched", "sprites"]) {
    for (const file of pngFiles(dirs[folder])) {
      const found = paletteProblem(readPng(join(dirs[folder], file)), palette);
      if (found) problems.push(`${folder}/${file}: ${found}`);
    }
  }

  const known = new Set(sheets.map(({ name }) => name));
  for (const file of pngFiles(dirs.generated)) {
    if (!known.has(file.slice(0, -".png".length))) {
      problems.push(`generated/${file} belongs to no generator`);
    }
  }

  for (const sheet of sheets) {
    const { name } = sheet;
    const generated = join(dirs.generated, `${name}.png`);
    const hasGenerated = existsSync(generated);
    if (!hasGenerated) {
      problems.push(`generated/${name}.png is missing: run art:gen`);
    } else if (pixelHash(readPng(generated)) !== pixelHash(sheet.generate(layout, palette, dirs))) {
      problems.push(`generated/${name}.png is out of date: run art:gen`);
    }

    if (hasGenerated && existsSync(join(dirs.retouched, `${name}.png`))) {
      const base = baseFile(dirs, name);
      if (!existsSync(base)) {
        problems.push(`retouched/${name}.png has no ${name}.base.sha256: art:approve records it`);
      } else if (readFileSync(base, "utf8").trim() !== pixelHash(readPng(generated))) {
        problems.push(
          `retouched/${name}.png is a stale retouch: ` +
            `generated/${name}.png changed since it was started`,
        );
      }
    }

    const winner = resolveSheet(name, dirs);
    const wrongSize = winner && sizeProblem(winner.image, expectedSize(sheet, layout));
    if (wrongSize) problems.push(`${name} ${wrongSize}`);
  }

  const plan = planBuild({ dirs, sheets, layout });
  const integrated = new Map(plan.integrated.map((entry) => [entry.name, entry]));
  for (const file of pngFiles(dirs.sprites)) {
    const name = file.slice(0, -".png".length);
    if (!known.has(name)) {
      problems.push(`sprites/${file} belongs to no sheet`);
    } else if (!integrated.has(name)) {
      problems.push(`sprites/${file} is integrated without a matching approval`);
    } else if (pixelHash(readPng(join(dirs.sprites, file))) !== integrated.get(name).winner.hash) {
      problems.push(`sprites/${file} is out of date: run art:build`);
    }
  }
  for (const name of integrated.keys()) {
    if (!existsSync(join(dirs.sprites, `${name}.png`))) {
      problems.push(`sprites/${name}.png is missing: run art:build`);
    }
  }
  const manifest = join(dirs.sprites, MANIFEST);
  const current = existsSync(manifest) ? readFileSync(manifest, "utf8") : null;
  if (current !== manifestText(plan.manifest)) {
    problems.push(`sprites/${MANIFEST} is out of date: run art:build`);
  }

  problems.push(...iconProblems({ dirs, palette }));
  return problems;
}

if (isMain(import.meta.url)) {
  const problems = checkArt();
  if (problems.length > 0) {
    for (const problem of problems) console.error(`art:check: ${problem}`);
    process.exit(1);
  }
  const icon = iconStatus();
  if (icon.state === "pending") console.log(`art:check: ${describeIcon(icon)}`);
  console.log("art:check: ok");
}
