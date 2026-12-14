// @vitest-environment node
import { describe, expect, it } from "vitest";

import { CLEAR, INK, MIST } from "../draw.mjs";
import { CLOSE, GEAR_SMALL, MINIMIZE, PIN, PIN_SOLID } from "./glyphs.mjs";
import titlebar, { TITLEBAR_FRAMES } from "./titlebar.mjs";
import { frameReader, itIsASheet, layout } from "./testkit";

const SIZE = 9;
const canvas = titlebar.draw();
const NAMES = [
  "minimize",
  "minimize-pressed",
  "close",
  "close-pressed",
  "pin",
  "pin-pressed",
  "pin-on",
  "settings",
  "settings-pressed",
];
const GLYPHS: Record<string, string[]> = {
  minimize: MINIMIZE,
  close: CLOSE,
  pin: PIN,
  settings: GEAR_SMALL,
};

/** The 5 by 5 glyph area of a frame, as rows of "#" (the glyph tone) and ".". */
const glyphOf = (index: number, glyphTone: number) => {
  const { at } = frameReader(canvas, SIZE, index);
  return Array.from({ length: 5 }, (_, y) =>
    Array.from({ length: 5 }, (_v, x) => (at(x + 2, y + 2) === glyphTone ? "#" : ".")).join(""),
  );
};

describe("titlebar sheet", () => {
  itIsASheet(titlebar, {
    count: 9,
    frame: { w: SIZE, h: SIZE },
    anchor: { x: 0, y: 0 },
    hash: "3de2b816358fcfe3e691e9dbea297cfd11628cca1e4935057b55f71d6a33c886",
  });

  it("names its frames in the order the UI looks them up", () => {
    expect(TITLEBAR_FRAMES).toEqual(NAMES);
  });

  it("is as large as the top bar buttons of the layout", () => {
    const { settings, pin, minimize, close } = layout.text;
    for (const button of [settings, pin, minimize, close]) expect([button.w, button.h]).toEqual([SIZE, SIZE]);
  });

  it.each(NAMES.map((name, i) => [name, i] as const))("frame %s is a 9 by 9 button with stepped corners", (_n, i) => {
    const { at, opaque } = frameReader(canvas, SIZE, i);
    expect([at(0, 0), at(8, 0), at(0, 8), at(8, 8)]).toEqual([CLEAR, CLEAR, CLEAR, CLEAR]);
    expect(opaque()).toHaveLength(81 - 4);
    expect([at(4, 0), at(0, 4), at(8, 4), at(4, 8)]).toEqual([MIST, MIST, MIST, MIST]);
  });

  it("draws idle buttons as mist on ink: a mist outline and glyph on an ink fill", () => {
    for (const [name, glyph] of Object.entries(GLYPHS)) {
      const index = NAMES.indexOf(name);
      expect([name, glyphOf(index, MIST)]).toEqual([name, glyph]);
      expect(frameReader(canvas, SIZE, index).at(1, 1)).toBe(INK);
    }
  });

  it("draws pressed buttons inverted: an ink glyph on a mist fill", () => {
    for (const name of ["minimize", "close", "pin", "settings"]) {
      const index = NAMES.indexOf(`${name}-pressed`);
      expect([name, glyphOf(index, INK)]).toEqual([name, GLYPHS[name]]);
      expect(frameReader(canvas, SIZE, index).at(1, 1)).toBe(MIST);
    }
  });

  it("shows the pin as a solid ink glyph on mist when it is on", () => {
    const index = NAMES.indexOf("pin-on");
    expect(glyphOf(index, INK)).toEqual(PIN_SOLID);
    expect(frameReader(canvas, SIZE, index).at(1, 1)).toBe(MIST);
  });

  it("is different in every frame", () => {
    const looks = NAMES.map((_n, i) => frameReader(canvas, SIZE, i).of(MIST).join());
    expect(new Set(looks).size).toBe(NAMES.length);
  });
});
