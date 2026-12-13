// @vitest-environment node
import { describe, expect, it } from "vitest";

import {
  BACK,
  CLOSE,
  DIGITS,
  GEAR,
  GEAR_SMALL,
  HISTORY,
  MINIMIZE,
  PAUSE,
  PIN,
  PIN_SOLID,
  PLATE_GLYPHS,
  PLAY,
  PLAY_WIDE,
  SLASH,
  SPEAKER_LOUD,
  SPEAKER_QUIET,
  STOP,
} from "./glyphs.mjs";

type Glyph = string[];
const size = (glyph: Glyph) => [glyph[0]!.length, glyph.length];
const flipRows = (glyph: Glyph) => [...glyph].reverse();
const flipColumns = (glyph: Glyph) => glyph.map((row) => [...row].reverse().join(""));
const count = (glyph: Glyph) => glyph.join("").split("#").length - 1;

describe("glyph bitmaps", () => {
  const all: Record<string, Glyph> = {
    ...Object.fromEntries(Object.entries(DIGITS as Record<string, Glyph>).map(([k, g]) => [`digit ${k}`, g])),
    ...Object.fromEntries(
      Object.entries(PLATE_GLYPHS as Record<string, Glyph>).map(([k, g]) => [`plate glyph ${k}`, g]),
    ),
    SLASH,
    PLAY,
    PLAY_WIDE,
    STOP,
    PAUSE,
    BACK,
    HISTORY,
    GEAR,
    GEAR_SMALL,
    MINIMIZE,
    CLOSE,
    PIN,
    PIN_SOLID,
    SPEAKER_QUIET,
    SPEAKER_LOUD,
  };

  it.each(Object.entries(all))("%s is a rectangle of # and . only, with something in it", (_name, glyph) => {
    expect(glyph.every((row) => /^[#.]+$/.test(row) && row.length === glyph[0]!.length)).toBe(true);
    expect(count(glyph)).toBeGreaterThan(0);
  });

  it("draws the numerals 1 and 3 of the speed plate on a 3 by 5 grid, different, and a 5 by 5 slash that is a true diagonal", () => {
    expect(Object.keys(DIGITS).sort()).toEqual(["1", "3"]);
    for (const glyph of Object.values(DIGITS as Record<string, Glyph>)) expect(size(glyph)).toEqual([3, 5]);
    expect(new Set(Object.values(DIGITS as Record<string, Glyph>).map((g) => g.join())).size).toBe(2);
    expect(SLASH).toEqual(["....#", "...#.", "..#..", ".#...", "#...."]);
    // One pixel per row, stepping one column left each row: no stubs, no thick spots.
    SLASH.forEach((row, y) => expect([y, row.indexOf("#"), row.lastIndexOf("#")]).toEqual([y, 4 - y, 4 - y]));
  });

  it("draws the icons on a 7 by 7 grid, the back arrow apart as 8 by 7, and the top bar glyphs on a 5 by 5 grid", () => {
    for (const glyph of [PLAY, PAUSE, HISTORY, GEAR]) expect(size(glyph)).toEqual([7, 7]);
    expect(size(BACK)).toEqual([8, 7]);
    for (const glyph of [MINIMIZE, CLOSE, PIN, PIN_SOLID, GEAR_SMALL]) expect(size(glyph)).toEqual([5, 5]);
  });

  it("keeps the shapes that must be symmetric symmetric", () => {
    expect(flipRows(PLAY)).toEqual(PLAY);
    expect(flipRows(PLAY_WIDE)).toEqual(PLAY_WIDE);
    expect(flipRows(BACK)).toEqual(BACK);
    expect(flipColumns(PAUSE)).toEqual(PAUSE);
    expect(flipColumns(GEAR)).toEqual(GEAR);
    expect(flipRows(GEAR)).toEqual(GEAR);
    expect(flipColumns(GEAR_SMALL)).toEqual(GEAR_SMALL);
    expect(flipRows(CLOSE)).toEqual(CLOSE);
    expect(flipColumns(CLOSE)).toEqual(CLOSE);
  });

  it("tells a hollow pin from a solid one, and a gear from a disc by its hole", () => {
    expect(count(PIN_SOLID)).toBeGreaterThan(count(PIN));
    expect(GEAR[3]![3]).toBe(".");
    expect(GEAR_SMALL[2]![2]).toBe(".");
  });

  it("keeps the original small gear (maintainer decision, G3 5.60e): four corner teeth round an open ring, symmetric both ways", () => {
    expect(GEAR_SMALL).toEqual(["#.#.#", ".###.", "##.##", ".###.", "#.#.#"]);
    expect(flipRows(GEAR_SMALL)).toEqual(GEAR_SMALL);
    expect(flipColumns(GEAR_SMALL)).toEqual(GEAR_SMALL);
  });

  it("draws a minimize line on the centre row and a pause as two bars", () => {
    expect(MINIMIZE.filter((_row, y) => y !== 2).join("")).not.toContain("#");
    expect(MINIMIZE[2]).toBe("#####");
    expect(PAUSE.every((row) => row === PAUSE[0])).toBe(true);
    expect(PAUSE[0]!.split(".").filter(Boolean)).toHaveLength(2);
  });

  it("points the play triangle right", () => {
    const widest = (glyph: Glyph) => glyph.map((row) => row.lastIndexOf("#"));
    expect(widest(PLAY)[3]).toBe(6);
    expect(widest(PLAY)[0]).toBeLessThan(widest(PLAY)[3]!);
  });

  it("points left with a tail one pixel longer than the 7x7 arrow (R2-D10, maintainer decision 2026-12-12)", () => {
    expect(BACK).toEqual([
      "...#....",
      "..##....",
      ".#######",
      "########",
      ".#######",
      "..##....",
      "...#....",
    ]);
    // The earlier left arrow (before the eject of 44e7bea): the same head and one tail column less.
    const arrow7 = ["...#...", "..##...", ".######", "#######", ".######", "..##...", "...#..."];
    expect(BACK.map((row) => row.slice(0, -1))).toEqual(arrow7);
    // The tip is on column 0 of the middle row, and the tail reaches the right edge on rows 2 to 4.
    expect(BACK[3]![0]).toBe("#");
    for (const y of [2, 3, 4]) expect(BACK[y]!.at(-1)).toBe("#");
    for (const y of [0, 1, 5, 6]) expect(BACK[y]!.at(-1)).toBe(".");
  });

  it("draws the volume speakers on seven rows: a quiet one 4 wide and a loud one 9 wide", () => {
    expect(size(SPEAKER_QUIET)).toEqual([4, 7]);
    expect(size(SPEAKER_LOUD)).toEqual([9, 7]);
    expect(SPEAKER_QUIET).toEqual(["...#", "..##", "####", "####", "####", "..##", "...#"]);
    expect(SPEAKER_LOUD).toEqual([
      "...#...#.",
      "..##....#",
      "####.#..#",
      "####.#..#",
      "####.#..#",
      "..##....#",
      "...#...#.",
    ]);
  });

  it("keeps both speakers symmetric top to bottom and gives the loud one two waves the quiet one lacks", () => {
    expect(flipRows(SPEAKER_QUIET)).toEqual(SPEAKER_QUIET);
    expect(flipRows(SPEAKER_LOUD)).toEqual(SPEAKER_LOUD);
    const [quiet, loud] = [SPEAKER_QUIET, SPEAKER_LOUD].map((g) => g.map((row) => row.slice(0, 4)));
    expect(loud).toEqual(quiet);
    expect(SPEAKER_LOUD.map((row) => row.slice(4)).join("")).toContain("#");
  });

  // The plate counter's font (R2-D4): the one source of `plate-digits.otf`.
  describe("the plate glyphs", () => {
    const plate = PLATE_GLYPHS as Record<string, Glyph>;
    const DESIGN: Record<string, Glyph> = {
      "0": ["###", "#.#", "#.#", "#.#", "###"],
      "1": [".#.", "##.", ".#.", ".#.", "###"],
      "2": ["###", "..#", "###", "#..", "###"],
      "3": ["###", "..#", "###", "..#", "###"],
      "4": ["#.#", "#.#", "###", "..#", "..#"],
      "5": ["###", "#..", "###", "..#", "###"],
      "6": ["###", "#..", "###", "#.#", "###"],
      "7": ["###", "..#", "..#", "..#", "..#"],
      "8": ["###", "#.#", "###", "#.#", "###"],
      "9": ["###", "#.#", "###", "..#", "###"],
      ":": [".", "#", ".", "#", "."],
      "/": ["..#", "..#", ".#.", "#..", "#.."],
    };

    it("are 5 rows tall: the digits 3 wide, ':' 1 wide and '/' 3 wide", () => {
      for (const [char, glyph] of Object.entries(plate)) {
        const width = char === ":" ? 1 : 3;
        expect(size(glyph), char).toEqual([width, 5]);
      }
    });

    it("hold exactly 0 to 9, ':' and '/'", () => {
      expect(Object.keys(plate).sort()).toEqual([..."0123456789:/"].sort());
    });

    it("are the bitmaps of the design, row by row, and 1 and 3 are today's", () => {
      expect(plate).toEqual(DESIGN);
      expect(plate["1"]).toEqual((DIGITS as Record<string, Glyph>)["1"]);
      expect(plate["3"]).toEqual((DIGITS as Record<string, Glyph>)["3"]);
    });

    it("draw ten different digits", () => {
      const digits = [..."0123456789"].map((d) => plate[d]!.join());
      expect(new Set(digits).size).toBe(10);
    });

    it("lean the slash right: its lit column never moves right going down", () => {
      const columns = plate["/"]!.map((row) => row.indexOf("#"));
      expect(columns).toEqual([2, 2, 1, 0, 0]);
      columns.slice(1).forEach((column, y) => expect(column).toBeLessThanOrEqual(columns[y]!));
    });
  });
});
