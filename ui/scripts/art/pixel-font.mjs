// Fonts made from pixel glyphs: live text that cannot drift from the art. One
// square contour per lit pixel, 100 font units to the art pixel, advance
// (width + 1) x 100 for 1 art px of air. The same glyphs give the same bytes.
import { readFileSync } from "node:fs";

import opentype from "opentype.js";

/** Font units per art pixel. */
const UNIT = 100;

/**
 * The date of the font's header, so the bytes never depend on the clock:
 * 2026-01-01T00:00:00Z. `opentype.js` takes the creation date as an option but
 * stamps the modification date from the system clock, so the clock is held at
 * this date while the bytes are written.
 */
const FIXED_EPOCH_SECONDS = 1_767_225_600;

/** The names of the glyphs that are not their own name, as the font lists them. */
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
  "'": "quotesingle",
  " ": "space",
};

/** One lit pixel as a closed square, drawn clockwise, its lower edge at `bottom` pixels over the line. */
function square(path, column, above) {
  const left = column * UNIT;
  const bottom = above * UNIT;
  path.moveTo(left, bottom);
  path.lineTo(left, bottom + UNIT);
  path.lineTo(left + UNIT, bottom + UNIT);
  path.lineTo(left + UNIT, bottom);
  path.close();
}

/** A glyph whose first `ascent` rows stand on the line and whose other rows hang under it. */
function glyphOf(char, bitmap, ascent) {
  const path = new opentype.Path();
  bitmap.forEach((line, row) => {
    [...line].forEach((cell, column) => {
      if (cell === "#") square(path, column, ascent - 1 - row);
    });
  });
  return new opentype.Glyph({
    name: NAMES[char] ?? char,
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

/**
 * The bytes of the font `familyName` of `glyphs` (rows of `#` and `.` by
 * character), with `ascent` rows over the line and `descent` rows under it. The
 * em is all of its rows.
 */
export function buildPixelFont({ familyName, glyphs, ascent, descent = 0 }) {
  const notdef = new opentype.Glyph({ name: ".notdef", advanceWidth: 4 * UNIT, path: new opentype.Path() });
  const font = new opentype.Font({
    familyName,
    styleName: "Regular",
    unitsPerEm: (ascent + descent) * UNIT,
    ascender: ascent * UNIT,
    descender: descent && -descent * UNIT,
    createdTimestamp: FIXED_EPOCH_SECONDS,
    glyphs: [notdef, ...Object.entries(glyphs).map(([char, bitmap]) => glyphOf(char, bitmap, ascent))],
  });
  return new Uint8Array(withFixedClock(() => font.toArrayBuffer()));
}

/** Whether the file at `target` holds `fresh`, the bytes of a fresh build; otherwise why not. */
export function checkFont(target, fresh) {
  const stale = { ok: false, message: `${target} is stale or missing. Run \`pnpm -C ui font\`.` };
  let current;
  try {
    current = readFileSync(target);
  } catch {
    return stale;
  }
  return Buffer.from(fresh).equals(current) ? { ok: true, message: "" } : stale;
}
