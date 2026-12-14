// @vitest-environment node
import { describe, expect, it } from "vitest";

import { CLEAR, MIST } from "../draw.mjs";
import { BACK, GEAR, HISTORY, PAUSE, PLAY } from "./glyphs.mjs";
import icons, { ICON_FRAMES } from "./icons.mjs";
import { frameReader, itIsASheet } from "./testkit";

/** One frame size for the sheet: 9 wide holds the 8-wide back arrow, 7 tall as every icon. */
const FRAME = { w: 9, h: 7 };
const canvas = icons.draw();
const NAMES = ["play", "pause", "back", "history", "settings"];
const GLYPHS = [PLAY, PAUSE, BACK, HISTORY, GEAR];
/**
 * The frame column each glyph starts at. The 7-wide icons sit at 1, so that
 * the 9-wide box centres them where they were; the 8-wide back arrow sits at
 * 0, its spare column on the right.
 */
const START = [1, 1, 0, 1, 1];

/** The frame as rows of text, `#` for mist. */
const rowsOf = (i: number) => {
  const { at } = frameReader(canvas, FRAME.w, i);
  return Array.from({ length: FRAME.h }, (_, y) =>
    Array.from({ length: FRAME.w }, (_v, x) => {
      const tone = at(x, y);
      expect([CLEAR, MIST]).toContain(tone);
      return tone === MIST ? "#" : ".";
    }).join(""),
  );
};

describe("icons sheet", () => {
  itIsASheet(icons, {
    count: 5,
    frame: FRAME,
    anchor: { x: 0, y: 0 },
    hash: "41c809fa31263365a0c657718588ef88de5f7d93972adaec32316e9f232248fa",
  });

  it("names its frames in the order the UI looks them up", () => {
    expect(ICON_FRAMES).toEqual(NAMES);
  });

  it.each(NAMES.map((name, i) => [name, i] as const))("draws %s in mist on a clear ground, at its start column", (_name, i) => {
    const glyph = GLYPHS[i]!;
    const start = START[i]!;
    const expected = glyph.map((row) => row.padStart(start + row.length, ".").padEnd(FRAME.w, "."));
    expect(rowsOf(i)).toEqual(expected);
  });

  it.each(["play", "pause", "history", "settings"].map((name) => [name, NAMES.indexOf(name)] as const))(
    "keeps %s 7 wide at frame column 1, so that it renders where it did in a 7-wide frame",
    (_name, i) => {
      const rows = rowsOf(i);
      expect(rows.map((row) => row[0])).toEqual(Array(7).fill("."));
      expect(rows.map((row) => row[8])).toEqual(Array(7).fill("."));
      expect(rows.map((row) => row.slice(1, 8))).toEqual(GLYPHS[i]);
    },
  );

  it("leaves the back arrow's spare column on the right, with its tail on the one before", () => {
    const rows = rowsOf(NAMES.indexOf("back"));
    expect(rows.map((row) => row[8])).toEqual(Array(7).fill("."));
    expect(rows.map((row) => row[0])).toEqual([".", ".", ".", "#", ".", ".", "."]);
    expect(rows.map((row) => row[7])).toEqual([".", ".", "#", "#", "#", ".", "."]);
  });

  it("draws the play and pause icons so that they are not mistaken for each other", () => {
    const looks = NAMES.map((_n, i) => frameReader(canvas, FRAME.w, i).of(MIST).join());
    expect(new Set(looks).size).toBe(5);
  });
});
