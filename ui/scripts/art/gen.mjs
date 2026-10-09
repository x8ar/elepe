// CLI: `pnpm -C ui art:gen` writes the generated sheets to design/art/generated/
// (or to the folder after `--out`). The output is reproducible: the same
// layout and tokens always give the same files.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { writePng } from "./png.mjs";
import { renderSheets } from "./sheets/index.mjs";

const flag = process.argv.indexOf("--out");
const target =
  flag > 0
    ? process.argv[flag + 1]
    : fileURLToPath(new URL("../../../design/art/generated", import.meta.url));

mkdirSync(target, { recursive: true });
for (const [name, image] of renderSheets()) {
  const file = join(target, `${name}.png`);
  writePng(file, image);
  console.log(`wrote ${file}`);
}
