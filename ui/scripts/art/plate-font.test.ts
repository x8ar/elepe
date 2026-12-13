// @vitest-environment node
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { create } from "fontkit";
import { afterEach, describe, expect, it, vi } from "vitest";

import { PLATE_GLYPHS } from "./sheets/glyphs.mjs";
import { buildPlateFont, checkPlateFont, PLATE_FONT_FILE } from "./plate-font.mjs";

// The plate counter's font (R2-D4, route A): built from the plate glyphs, one
// square contour per lit pixel, read back here with `fontkit` (which only reads).

type Bitmap = string[];
const glyphs = PLATE_GLYPHS as Record<string, Bitmap>;
const CHARS = Object.keys(glyphs);
const UNIT = 100;
const ROWS = 5;

const open = (bytes: Uint8Array | Buffer) => create(Buffer.from(bytes));
const font = () => open(buildPlateFont());
const lit = (bitmap: Bitmap) => bitmap.join("").split("#").length - 1;

type Point = [number, number];
/** The closed polygons of a glyph path, from its drawing commands. */
function contours(path: { commands: { command: string; args: number[] }[] }): Point[][] {
  const polygons: Point[][] = [];
  for (const { command, args } of path.commands) {
    if (command === "moveTo") polygons.push([[args[0]!, args[1]!]]);
    else if (command === "lineTo") polygons.at(-1)!.push([args[0]!, args[1]!]);
    else if (command !== "closePath") throw new Error(`unexpected command ${command}`);
  }
  return polygons;
}

/** Whether (x, y) is inside the polygon (even-odd ray casting). */
function inside([x, y]: Point, polygon: Point[]): boolean {
  let hit = false;
  polygon.forEach(([x1, y1], i) => {
    const [x2, y2] = polygon[(i + 1) % polygon.length]!;
    if (y1 > y !== y2 > y && x < ((x2 - x1) * (y - y1)) / (y2 - y1) + x1) hit = !hit;
  });
  return hit;
}

/** A glyph read back onto a grid of its own width by 5 rows: `#` where a cell centre is inside. */
function rasterise(path: Parameters<typeof contours>[0], width: number): Bitmap {
  const polygons = contours(path);
  return Array.from({ length: ROWS }, (_, row) =>
    Array.from({ length: width }, (_, column) => {
      const centre: Point = [column * UNIT + UNIT / 2, (ROWS - 1 - row) * UNIT + UNIT / 2];
      return polygons.some((polygon) => inside(centre, polygon)) ? "#" : ".";
    }).join(""),
  );
}

describe("buildPlateFont", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("builds the same bytes twice whatever the system clock", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2020-02-02T02:02:02Z"));
    const first = Buffer.from(buildPlateFont());
    vi.setSystemTime(new Date("2031-12-31T23:59:59Z"));
    const second = Buffer.from(buildPlateFont());

    expect(second.equals(first)).toBe(true);
  });

  it("fixes the dates of the header, so no clock reaches the bytes", () => {
    // fontkit reads a LONGDATETIME as [high, low] words of seconds since 1904-01-01.
    const { head } = font();
    const unixSeconds = ([high, low]: number[]) => high! * 2 ** 32 + (low! >>> 0) - 2_082_844_800;

    expect(new Date(unixSeconds(head.created) * 1000).toISOString()).toBe("2026-01-01T00:00:00.000Z");
    expect(unixSeconds(head.modified)).toBe(unixSeconds(head.created));
  });

  it("leaves the real clock alone after building", () => {
    const RealDate = globalThis.Date;
    buildPlateFont();

    expect(globalThis.Date).toBe(RealDate);
  });

  it("has 500 units per em, an ascender of 500 and a descender of 0", () => {
    const built = font();

    expect(built.unitsPerEm).toBe(500);
    expect(built.ascent).toBe(500);
    expect(Math.abs(built.descent)).toBe(0);
  });

  it("is named Plate Digits", () => {
    expect(font().familyName).toBe("Plate Digits");
  });

  it.each(CHARS)("advances %s by (its width + 1) x 100 units", (char) => {
    const width = glyphs[char]![0]!.length;

    expect(font().glyphForCodePoint(char.codePointAt(0)!).advanceWidth).toBe((width + 1) * UNIT);
  });

  it.each(CHARS)("draws every lit pixel of %s as one 100 x 100 square contour and nothing else", (char) => {
    const polygons = contours(font().glyphForCodePoint(char.codePointAt(0)!).path);

    expect(polygons).toHaveLength(lit(glyphs[char]!));
    for (const polygon of polygons) {
      expect(polygon.length, "four corners").toBeGreaterThanOrEqual(4);
      const xs = polygon.map(([x]) => x);
      const ys = polygon.map(([, y]) => y);
      expect(Math.max(...xs) - Math.min(...xs)).toBe(UNIT);
      expect(Math.max(...ys) - Math.min(...ys)).toBe(UNIT);
      expect(Math.min(...xs) % UNIT).toBe(0);
      expect(Math.min(...ys) % UNIT).toBe(0);
    }
  });

  it.each(CHARS)("reads %s back onto its grid as its bitmap", (char) => {
    const bitmap = glyphs[char]!;

    expect(rasterise(font().glyphForCodePoint(char.codePointAt(0)!).path, bitmap[0]!.length)).toEqual(bitmap);
  });

  it("maps the characters 0-9, ':' and '/' to those glyphs and nothing else but .notdef", () => {
    const built = font();

    expect([...built.characterSet].sort((a, b) => a - b)).toEqual(
      CHARS.map((char) => char.codePointAt(0)!).sort((a, b) => a - b),
    );
    expect(built.numGlyphs).toBe(CHARS.length + 1);
    expect(built.getGlyph(0).name).toBe(".notdef");
    const distinct = new Set(CHARS.map((char) => built.glyphForCodePoint(char.codePointAt(0)!).id));
    expect(distinct.size).toBe(CHARS.length);
    expect(distinct.has(0)).toBe(false);
  });
});

describe("the committed plate-digits.otf", () => {
  it("equals a fresh build", () => {
    expect(Buffer.from(buildPlateFont()).equals(readFileSync(PLATE_FONT_FILE))).toBe(true);
  });
});

describe("checkPlateFont (what `pnpm -C ui font:check` runs)", () => {
  const dirs: string[] = [];
  const temporary = () => {
    const dir = mkdtempSync(join(tmpdir(), "plate-font-"));
    dirs.push(dir);
    return join(dir, "plate-digits.otf");
  };
  afterEach(() => {
    for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  it("passes when the bytes are a fresh build", () => {
    const target = temporary();
    writeFileSync(target, buildPlateFont());

    expect(checkPlateFont(target)).toEqual({ ok: true, message: "" });
  });

  it("fails with a message to run `pnpm -C ui font` when the bytes differ", () => {
    const target = temporary();
    writeFileSync(target, Buffer.from("not the font"));
    const result = checkPlateFont(target);

    expect(result.ok).toBe(false);
    expect(result.message).toContain("pnpm -C ui font");
  });

  it("fails with the same message when the file is missing", () => {
    const result = checkPlateFont(temporary());

    expect(result.ok).toBe(false);
    expect(result.message).toContain("pnpm -C ui font");
  });
});
