// @vitest-environment node
import { describe, expect, it } from "vitest";

import { CLEAR, MIST } from "../draw.mjs";
import { BACK, GEAR, HISTORY, PAUSE, PLAY } from "./glyphs.mjs";
import icons, { ICON_FRAMES } from "./icons.mjs";
import { frameReader, itIsASheet } from "./testkit";

const SIZE = 7;
const canvas = icons.draw();
const NAMES = ["play", "pause", "back", "history", "settings"];
const GLYPHS = [PLAY, PAUSE, BACK, HISTORY, GEAR];

describe("icons sheet", () => {
  itIsASheet(icons, {
    count: 5,
    frame: { w: SIZE, h: SIZE },
    anchor: { x: 0, y: 0 },
    hash: "e1d1a9eb0256040698c92e09f43882c7f4f85a807052cd6ef72317480ec62620",
  });

  it("names its frames in the order the UI looks them up", () => {
    expect(ICON_FRAMES).toEqual(NAMES);
  });

  it.each(NAMES.map((name, i) => [name, i] as const))("draws %s in mist on a clear ground", (_name, i) => {
    const { at } = frameReader(canvas, SIZE, i);
    const rows = Array.from({ length: SIZE }, (_, y) =>
      Array.from({ length: SIZE }, (_v, x) => {
        const tone = at(x, y);
        expect([CLEAR, MIST]).toContain(tone);
        return tone === MIST ? "#" : ".";
      }).join(""),
    );
    expect(rows).toEqual(GLYPHS[i]);
  });

  it("draws the play and pause icons so that they are not mistaken for each other", () => {
    const looks = NAMES.map((_n, i) => frameReader(canvas, SIZE, i).of(MIST).join());
    expect(new Set(looks).size).toBe(5);
  });
});
