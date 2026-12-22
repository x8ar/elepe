// @vitest-environment node
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { FONT_FILES, readAdvances, renderAdvances, replaceBlock } from "../../../scripts/text-metrics.mjs";
import {
  ADVANCES,
  ENTRY_CHROME,
  GAP,
  KEY_CHROME,
  textMetrics,
  wrapLines,
  type Face,
  type TextMetrics,
} from "./textMetrics";

describe("textMetrics line, key, entry and gap", () => {
  it("line is 14, 9, 14 (pixel) and 15, 10, 15 (accessible) at N = 2, 3, 4", () => {
    expect([2, 3, 4].map((n) => textMetrics(n, "pixel").line)).toEqual([14, 9, 14]);
    expect([2, 3, 4].map((n) => textMetrics(n, "accessible").line)).toEqual([15, 10, 15]);
  });

  it("has a value for N = 1: the smallest crisp size is a 27 and a 29 art pixel line", () => {
    expect(textMetrics(1, "pixel").line).toBe(27);
    expect(textMetrics(1, "accessible").line).toBe(29);
  });

  it("key = line + 4, entry = line + 2, gap = 2", () => {
    for (const face of ["pixel", "accessible"] as const) {
      for (const n of [1, 2, 3, 4]) {
        const m = textMetrics(n, face);
        expect(m.key).toBe(m.line + 4);
        expect(m.entry).toBe(m.line + 2);
        expect(m.gap).toBe(2);
      }
    }
    expect([KEY_CHROME, ENTRY_CHROME, GAP]).toEqual([4, 2, 2]);
  });

  it("gives the keys and entries the design table: 18 / 13 / 18 and 16 / 11 / 16 (pixel)", () => {
    expect([2, 3, 4].map((n) => textMetrics(n, "pixel").key)).toEqual([18, 13, 18]);
    expect([2, 3, 4].map((n) => textMetrics(n, "pixel").entry)).toEqual([16, 11, 16]);
    expect([2, 3, 4].map((n) => textMetrics(n, "accessible").key)).toEqual([19, 14, 19]);
    expect([2, 3, 4].map((n) => textMetrics(n, "accessible").entry)).toEqual([17, 12, 17]);
  });
});

describe("textMetrics width", () => {
  it("sums the advances: an A of the pixel face is 16 device px, so 8 art px at N = 2", () => {
    const m = textMetrics(2, "pixel");

    expect(m.width("A")).toBeCloseTo(8, 6);
    expect(m.width("AA")).toBeCloseTo(16, 6);
    expect(m.width("A A")).toBeCloseTo(8 + 5 + 8, 6);
    expect(m.width("")).toBe(0);
  });

  it("scales with the art scale: the same text is a third narrower at N = 3 than 2 in device terms", () => {
    expect(textMetrics(3, "pixel").width("AA")).toBeCloseTo((16 * 2) / 3, 6);
  });

  it("uses the accessible face's own advances", () => {
    const m = textMetrics(2, "accessible");

    expect(m.width("A")).toBeCloseTo((0.626 * (19 / 0.668)) / 2, 6);
  });

  it("counts a character outside Latin-1 as one em", () => {
    const m = textMetrics(2, "pixel");

    expect(m.width("Ж")).toBeCloseTo(1000 / 38 / 2, 6);
    expect(m.width("AЖ")).toBeCloseTo(8 + 1000 / 38 / 2, 6);
  });

  it("counts a character of the table that the font lacks as one em, too", () => {
    expect(textMetrics(2, "pixel").width("\u0085")).toBeCloseTo(1000 / 38 / 2, 6);
  });

  it("counts an astral character once, not as two halves", () => {
    expect(textMetrics(2, "pixel").width("😀")).toBeCloseTo(1000 / 38 / 2, 6);
  });
});

describe("textMetrics tabularWidth", () => {
  it("counts every digit of the accessible face at its tabular width, 639 of 1000, and the rest from the table", () => {
    const m = textMetrics(2, "accessible");
    // Font units to art px: the accessible size at 2x is 19 / 0.668 device px.
    const art = (units: number) => (units / 1000) * (19 / 0.668) / 2;

    expect(ADVANCES.accessible.tabularDigit).toBe(639);
    for (const digit of "0123456789") expect(m.tabularWidth(digit), digit).toBeCloseTo(art(639), 6);
    expect(m.tabularWidth("A 1")).toBeCloseTo(m.width("A ") + art(639), 6);
    expect(m.tabularWidth("Nov 11")).toBeGreaterThan(m.width("Nov 11"));
    expect(m.tabularWidth("")).toBe(0);
  });

  it("is the table's width in the pixel face, whose font has no tabular figures", () => {
    const m = textMetrics(2, "pixel");

    expect(ADVANCES.pixel.tabularDigit).toBeUndefined();
    for (const text of ["0123456789", "Nov 11, 2025", "15:04"]) expect(m.tabularWidth(text), text).toBe(m.width(text));
  });
});

/** A metrics value with a simple width, for the wrapping rules alone. */
const fixed = (perChar: number): TextMetrics => ({
  line: 10,
  key: 14,
  entry: 12,
  gap: 2,
  width: (text) => text.length * perChar,
  tabularWidth: (text) => text.length * perChar,
});

describe("wrapLines", () => {
  it("counts the lines of a known string in a known box", () => {
    // "hello world foo": hello = 25, hello world = 55, world foo = 45, at 5 per character.
    expect(wrapLines("hello world foo", 60, fixed(5))).toBe(2);
    expect(wrapLines("hello world foo", 30, fixed(5))).toBe(3);
    expect(wrapLines("hello world foo", 200, fixed(5))).toBe(1);
  });

  it("counts a text of the real face: three 'AAAAA' words (130 art px) fit a 172 px box", () => {
    const words = Array.from({ length: 10 }, () => "AAAAA").join(" ");

    expect(wrapLines(words, 172, textMetrics(2, "pixel"))).toBe(4);
  });

  it("breaks a word wider than the box over as many lines as it needs", () => {
    expect(wrapLines("abcdefghij", 20, fixed(5))).toBe(3);
    expect(wrapLines("ab abcdefghij", 20, fixed(5))).toBe(4);
  });

  it("counts a hard line break as a new line and an empty text as no line", () => {
    expect(wrapLines("one\ntwo", 200, fixed(5))).toBe(2);
    expect(wrapLines("", 200, fixed(5))).toBe(0);
  });

  it("takes an endless number of lines in a box that holds nothing", () => {
    expect(wrapLines("a", 0, fixed(5))).toBe(Number.POSITIVE_INFINITY);
    expect(wrapLines("a", -4, fixed(5))).toBe(Number.POSITIVE_INFINITY);
  });

  it("keeps a fitting text on one line however many spaces it has", () => {
    expect(wrapLines("a  b", 200, fixed(5))).toBe(1);
  });
});

describe("the advance tables", () => {
  const faces: Face[] = ["pixel", "accessible"];

  it("cover U+0020 to U+00FF for both faces", () => {
    for (const face of faces) {
      expect(ADVANCES[face].unitsPerEm).toBe(1000);
      expect(ADVANCES[face].advances).toHaveLength(224);
    }
  });

  it("equal a regeneration from the shipped fonts", () => {
    for (const face of faces) {
      expect(ADVANCES[face], face).toEqual(readAdvances(FONT_FILES[face]));
    }
  });

  it("are the block between the markers of textMetrics.ts, exactly as the script writes it", () => {
    const source = readFileSync(fileURLToPath(new URL("./textMetrics.ts", import.meta.url)), "utf8");
    const block = renderAdvances({
      pixel: readAdvances(FONT_FILES.pixel),
      accessible: readAdvances(FONT_FILES.accessible),
    });

    expect(replaceBlock(source, block)).toBe(source);
  });
});
