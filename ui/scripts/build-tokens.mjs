// CLI: `pnpm tokens` writes ui/src/styles/tokens.css;
// `pnpm -C ui tokens:check` fails if the committed file is stale.
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { renderCss } from "./tokens.mjs";

const source = fileURLToPath(new URL("../../design/tokens/tokens.json", import.meta.url));
const target = fileURLToPath(new URL("../src/styles/tokens.css", import.meta.url));

const css = renderCss(JSON.parse(readFileSync(source, "utf8")));

if (process.argv.includes("--check")) {
  let current = "";
  try {
    current = readFileSync(target, "utf8");
  } catch {
    // Missing file counts as stale.
  }
  if (current !== css) {
    console.error("ui/src/styles/tokens.css is stale. Run `pnpm tokens`.");
    process.exit(1);
  }
} else {
  writeFileSync(target, css);
  console.log(`wrote ${target}`);
}
