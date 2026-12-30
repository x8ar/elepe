// @vitest-environment node
import { create } from "fontkit";
import { describe, expect, it } from "vitest";

import { BAR_FONT_FILE, BAR_WORDS, buildBarFont } from "./bar-font.mjs";
import { checkFont } from "./pixel-font.mjs";
import { BAR_GLYPHS } from "./sheets/glyphs.mjs";

// The small lettering of the top bar: 7 art px capitals and 2 rows below the line, built like the plate font.

const glyphs = BAR_GLYPHS as Record<string, string[]>;
const CHARS = Object.keys(glyphs);
const UNIT = 100;
const font = () => create(Buffer.from(buildBarFont()));

describe("buildBarFont", () => {
  it("has 9 rows to the em: 7 above the line and 2 below", () => {
    const built = font();

    expect(built.familyName).toBe("Bar Letters");
    expect([built.unitsPerEm, built.ascent, built.descent]).toEqual([900, 700, -200]);
  });

  it("draws every character as 9 rows of one width", () => {
    for (const char of CHARS) {
      expect([char, glyphs[char]!.length]).toEqual([char, 9]);
      expect([char, new Set(glyphs[char]!.map((row) => row.length)).size]).toEqual([char, 1]);
    }
  });

  it.each(CHARS)("puts the pixels of %s on their rows, and advances by its width and 1 px of air", (char) => {
    const bitmap = glyphs[char]!;
    const glyph = font().glyphForCodePoint(char.codePointAt(0)!);
    const corners = glyph.path.commands.filter(({ command }: { command: string }) => command === "moveTo");
    const pixels = bitmap.flatMap((row, y) => [...row].flatMap((cell, x) => (cell === "#" ? [`${x},${y}`] : [])));

    expect(glyph.advanceWidth).toBe((bitmap[0]!.length + 1) * UNIT);
    // Each square starts at its lower left corner.
    expect(corners.map(({ args: [x, y] }: { args: number[] }) => `${x! / UNIT},${6 - y! / UNIT}`)).toEqual(pixels);
  });

  it("has every letter of the words of the bar", () => {
    const known = new Set(font().characterSet);

    for (const char of BAR_WORDS.join("")) expect([char, known.has(char.codePointAt(0)!)]).toEqual([char, true]);
  });

  it("is the committed file", () => {
    expect(checkFont(BAR_FONT_FILE, buildBarFont())).toEqual({ ok: true, message: "" });
  });
});
