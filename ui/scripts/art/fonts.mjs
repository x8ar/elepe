// CLI: `pnpm -C ui font` writes the fonts made from pixel glyphs;
// `pnpm -C ui font:check` fails if a committed file differs from a fresh build.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

import { BAR_FONT_FILE, buildBarFont } from "./bar-font.mjs";
import { checkFont } from "./pixel-font.mjs";
import { PLATE_FONT_FILE, buildPlateFont } from "./plate-font.mjs";

for (const [file, bytes] of [
  [PLATE_FONT_FILE, buildPlateFont()],
  [BAR_FONT_FILE, buildBarFont()],
]) {
  if (process.argv.includes("--check")) {
    const { ok, message } = checkFont(file, bytes);
    if (!ok) {
      console.error(message);
      process.exitCode = 1;
    }
  } else {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, bytes);
    console.log(`wrote ${file}`);
  }
}
