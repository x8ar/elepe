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
    hash: "f62a49b437cced1047afa36438fd3130c8c1a22f3cf3853f5cd88750d5fa0f05",
  });

  it("names its frames in the order the UI looks them up", () => {
    expect(TITLEBAR_FRAMES).toEqual(NAMES);
  });

  it("the minimize glyph is the 5 px line on the centre row of its 9 x 9 frame", () => {
    for (const name of ["minimize", "minimize-pressed"]) {
      const index = NAMES.indexOf(name);
      const { at } = frameReader(canvas, SIZE, index);
      const tone = name === "minimize" ? MIST : INK;
      // Row 4 of 9 is the middle one; the line runs over columns 2 to 6, 1 px of air at both ends.
      expect([name, [0, 1, 2, 3, 4, 5, 6, 7, 8].map((x) => at(x, 4) === tone && x > 0 && x < 8)]).toEqual([
        name,
        [false, false, true, true, true, true, true, false, false],
      ]);
      for (const y of [2, 3, 5, 6]) expect([name, y, at(4, y)]).toEqual([name, y, name === "minimize" ? INK : MIST]);
    }
  });

  it("the gear leaves 1 px of air to the frame on every side", () => {
    for (const name of ["settings", "settings-pressed"]) {
      const { at } = frameReader(canvas, SIZE, NAMES.indexOf(name));
      const fill = name === "settings" ? INK : MIST;
      // The ring just inside the outline (rows and columns 1 and 7) is all fill, so no tooth touches the key border.
      for (let i = 1; i <= 7; i++) {
        expect([name, "top", i, at(i, 1)]).toEqual([name, "top", i, fill]);
        expect([name, "bottom", i, at(i, 7)]).toEqual([name, "bottom", i, fill]);
        expect([name, "left", i, at(1, i)]).toEqual([name, "left", i, fill]);
        expect([name, "right", i, at(7, i)]).toEqual([name, "right", i, fill]);
      }
    }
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
