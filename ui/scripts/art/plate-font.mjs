// CLI: `pnpm -C ui font` writes ui/src/assets/fonts/plate/plate-digits.otf;
// `pnpm -C ui font:check` fails if the committed file differs from a fresh build.
//
// The plate counter (R2-D4, route A) is live text in a font made from the
// plate's own pixel glyphs (`PLATE_GLYPHS`, sheets/glyphs.mjs), so the text
// stays real text and the font cannot drift from the art. One square contour
// per lit pixel, 100 font units to the art pixel, 500 units to the em (the
// glyphs are 5 art px tall), advance (width + 1) x 100 for 1 art px of air.
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";

import opentype from "opentype.js";

import { PLATE_GLYPHS } from "./sheets/glyphs.mjs";

export const PLATE_FONT_FILE = fileURLToPath(
  new URL("../../src/assets/fonts/plate/plate-digits.otf", import.meta.url),
);

/** Font units per art pixel. */
const UNIT = 100;
/** The glyphs are 5 art px tall: the em, the ascender, and nothing below the baseline. */
const ROWS = 5;
const EM = ROWS * UNIT;

/**
 * The date of the font's header, so the bytes never depend on the clock:
 * 2026-01-01T00:00:00Z. `opentype.js` takes the creation date as an option but
 * stamps the modification date from the system clock, so the clock is held at
 * this date while the bytes are written.
 */
const FIXED_EPOCH_SECONDS = 1_767_225_600;

/** The names of the glyphs, as the font lists them. */
const NAMES = {
  0: "zero",
  1: "one",
  2: "two",
  3: "three",
  4: "four",
  5: "five",
  6: "six",
  7: "seven",
  8: "eight",
  9: "nine",
  ":": "colon",
  "/": "slash",
};

/** One lit pixel as a closed square, drawn clockwise, with `row` 0 at the top. */
function square(path, column, row) {
  const left = column * UNIT;
  const bottom = (ROWS - 1 - row) * UNIT;
  path.moveTo(left, bottom);
  path.lineTo(left, bottom + UNIT);
  path.lineTo(left + UNIT, bottom + UNIT);
  path.lineTo(left + UNIT, bottom);
  path.close();
}

function glyphOf(char, bitmap) {
  const path = new opentype.Path();
  bitmap.forEach((line, row) => {
    [...line].forEach((cell, column) => {
      if (cell === "#") square(path, column, row);
    });
  });
  return new opentype.Glyph({
    name: NAMES[char],
    unicode: char.codePointAt(0),
    advanceWidth: (bitmap[0].length + 1) * UNIT,
    path,
  });
}

/** Runs `write` with `new Date()` and `Date.now()` held at the fixed date. */
function withFixedClock(write) {
  const RealDate = globalThis.Date;
  const fixed = FIXED_EPOCH_SECONDS * 1000;
  globalThis.Date = class FixedDate extends RealDate {
    constructor(...args) {
      if (args.length === 0) super(fixed);
      else super(...args);
    }

    static now() {
      return fixed;
    }
  };
  try {
    return write();
  } finally {
    globalThis.Date = RealDate;
  }
}

/** The bytes of the plate font, built from `PLATE_GLYPHS`. The same bytes on every run. */
export function buildPlateFont() {
  const notdef = new opentype.Glyph({ name: ".notdef", advanceWidth: 4 * UNIT, path: new opentype.Path() });
  const font = new opentype.Font({
    familyName: "Plate Digits",
    styleName: "Regular",
    unitsPerEm: EM,
    ascender: EM,
    descender: 0,
    createdTimestamp: FIXED_EPOCH_SECONDS,
    glyphs: [notdef, ...Object.entries(PLATE_GLYPHS).map(([char, bitmap]) => glyphOf(char, bitmap))],
  });
  return new Uint8Array(withFixedClock(() => font.toArrayBuffer()));
}

/** Writes the font to `target`. */
export function writePlateFont(target = PLATE_FONT_FILE) {
  writeFileSync(target, buildPlateFont());
}

/** Whether the file at `target` holds a fresh build; otherwise why not. */
export function checkPlateFont(target = PLATE_FONT_FILE) {
  const stale = { ok: false, message: `${target} is stale or missing. Run \`pnpm -C ui font\`.` };
  let current;
  try {
    current = readFileSync(target);
  } catch {
    return stale;
  }
  return Buffer.from(buildPlateFont()).equals(current) ? { ok: true, message: "" } : stale;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.includes("--check")) {
    const { ok, message } = checkPlateFont();
    if (!ok) {
      console.error(message);
      process.exit(1);
    }
  } else {
    writePlateFont();
    console.log(`wrote ${PLATE_FONT_FILE}`);
  }
}
