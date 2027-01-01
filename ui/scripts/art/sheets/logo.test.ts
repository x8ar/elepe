// @vitest-environment node
import { describe, expect, it } from "vitest";

import { MIST } from "../draw.mjs";
import { readPng } from "../png.mjs";
import logo, { LETTERS } from "./logo.mjs";
import { frameReader, itIsASheet, layout, palette } from "./testkit";

describe("logo sheet", () => {
  itIsASheet(logo, {
    count: 1,
    frame: { w: 71, h: 24 },
    anchor: { x: 0, y: 0 },
    hash: "3fffd6cb0ed381cf56eac058c5d384a50f85fa0c0d5762232f5c46e6566ff956",
  });

  it("holds the 24 px app icon unchanged, at the left", () => {
    const master = readPng(new URL("../../../../design/art/icon/icon-24.png", import.meta.url));
    const sheet = logo.generate(layout, palette);
    for (let y = 0; y < 24; y++) {
      const row = sheet.data.subarray(y * 71 * 4, (y * 71 + 24) * 4);
      expect([y, Array.from(row)]).toEqual([y, Array.from(master.data.subarray(y * 24 * 4, (y + 1) * 24 * 4))]);
    }
  });

  it("writes the name in mist, 5 art px after the disc and up to the last column", () => {
    const at = frameReader(logo.draw(layout, palette), 71, 0);
    const name = at.opaque().filter((spot) => Number(spot.split(",")[0]) >= 24);
    const columns = name.map((spot) => Number(spot.split(",")[0]));

    expect(LETTERS).toHaveLength(12);
    expect([Math.min(...columns), Math.max(...columns)]).toEqual([29, 70]);
    expect(at.of(MIST)).toEqual(expect.arrayContaining(name));
  });
});
