// CLI: `pnpm -C ui metrics` rewrites the advance tables in
// ui/src/features/window/textMetrics.ts from the shipped fonts;
// `pnpm -C ui metrics:check` fails if the committed tables are stale.
//
// The tables hold the advance width of U+0020 to U+00FF, in font units, for
// the two faces of the app, and the width of a tabular digit where a face has
// one. They are what lets a pure function say how wide a text is, and so how
// many lines it wraps to, without measuring the DOM.
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";

import { openSync } from "fontkit";

/**
 * The shipped font file of each face: the files the style sheets load
 * (`base.css`), reached through node_modules because the packages do not export them.
 */
export const FONT_FILES = {
  pixel: fileURLToPath(
    new URL("../node_modules/geist/dist/fonts/geist-pixel/GeistPixel-Square.woff2", import.meta.url),
  ),
  accessible: fileURLToPath(
    new URL(
      "../node_modules/@fontsource/atkinson-hyperlegible/files/atkinson-hyperlegible-latin-400-normal.woff2",
      import.meta.url,
    ),
  ),
};

/** The first and last characters of the tables: Basic Latin and Latin-1. */
export const FIRST = 0x20;
export const LAST = 0xff;

const BEGIN = "// BEGIN GENERATED ADVANCES";
const END = "// END GENERATED ADVANCES";
const PER_LINE = 16;

/**
 * The advance of every character from `FIRST` to `LAST` in the font, in font
 * units. A character the font lacks is one em wide, as the app counts any
 * character outside the tables.
 */
export function readAdvances(file) {
  const font = openSync(file);
  const advances = [];
  for (let code = FIRST; code <= LAST; code += 1) {
    advances.push(font.hasGlyphForCodePoint(code) ? font.glyphForCodePoint(code).advanceWidth : font.unitsPerEm);
  }
  const tabularDigit = readTabularDigit(font);
  return { unitsPerEm: font.unitsPerEm, ...(tabularDigit === undefined ? {} : { tabularDigit }), advances };
}

/**
 * The advance of a digit drawn with tabular figures (`tnum`, what `tabular-nums` asks for), in font units, or
 * `undefined` for a font without the feature, whose digits keep their own widths.
 */
function readTabularDigit(font) {
  if (!font.availableFeatures.includes("tnum")) return undefined;
  const widths = new Set(font.layout("0123456789", ["tnum"]).positions.map((position) => position.xAdvance));
  if (widths.size !== 1) throw new Error("the tabular digits of the font do not share one width");
  return [...widths][0];
}

/** The TypeScript between the markers: one table per face. */
export function renderAdvances(tables) {
  const face = (name) => {
    const { unitsPerEm, tabularDigit, advances } = tables[name];
    const rows = [];
    for (let i = 0; i < advances.length; i += PER_LINE) {
      rows.push(`      ${advances.slice(i, i + PER_LINE).join(", ")},`);
    }
    const tabular = tabularDigit === undefined ? "" : `    tabularDigit: ${tabularDigit},\n`;
    return `  ${name}: {\n    unitsPerEm: ${unitsPerEm},\n${tabular}    advances: [\n${rows.join("\n")}\n    ],\n  },`;
  };
  return [
    `${BEGIN} (ui/scripts/text-metrics.mjs; run \`pnpm -C ui metrics\`, do not edit)`,
    "export const ADVANCES: Record<Face, FaceAdvances> = {",
    face("pixel"),
    face("accessible"),
    "};",
    `${END}\n`,
  ].join("\n");
}

/** `source` with the text between the markers replaced by `block`. */
export function replaceBlock(source, block) {
  const start = source.indexOf(BEGIN);
  const end = source.indexOf(END);
  if (start < 0 || end < start) throw new Error("textMetrics.ts has no generated-advances markers");
  return source.slice(0, start) + block.trimEnd() + source.slice(end + END.length);
}

const target = fileURLToPath(new URL("../src/features/window/textMetrics.ts", import.meta.url));

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const block = renderAdvances({
    pixel: readAdvances(FONT_FILES.pixel),
    accessible: readAdvances(FONT_FILES.accessible),
  });
  const current = readFileSync(target, "utf8");
  const next = replaceBlock(current, block);
  if (process.argv.includes("--check")) {
    if (next !== current) {
      console.error("ui/src/features/window/textMetrics.ts is stale. Run `pnpm -C ui metrics`.");
      process.exit(1);
    }
  } else {
    writeFileSync(target, next);
    console.log(`wrote ${target}`);
  }
}
