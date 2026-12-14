// @vitest-environment node
import { describe, expect, it } from "vitest";

import { CLEAR, INK, MIST, SAGE, SHADE } from "../draw.mjs";
import lid from "./lid.mjs";
import { frameReader, itIsASheet, layout } from "./testkit";

const W = 180;
const H = 137;
const canvas = lid.draw(layout);
const { at, opaque } = frameReader(canvas, W, 0);

describe("lid sheet", () => {
  itIsASheet(lid, {
    count: 1,
    frame: { w: W, h: H },
    anchor: { x: 0, y: 0 },
    hash: "92ad027fdaafb512dc94b31806b92606088346ae6a0832417588a45cdeab67dc",
  });

  it("covers the platter and the arm base, from the platter's top left", () => {
    const { platter, armBase } = layout.layers;
    expect(platter.x + W).toBe(armBase.x + armBase.w);
    expect(H).toBe(platter.h);
  });

  it("is a closed body with stepped corners and no holes", () => {
    expect([at(0, 0), at(3, 0), at(0, 3), at(W - 1, 0), at(0, H - 1), at(W - 1, H - 1)]).toEqual(
      Array(6).fill(CLEAR),
    );
    expect(at(4, 0)).toBe(INK);
    expect(opaque()).toHaveLength(W * H - 4 * 10);
  });

  it("is outlined in ink along every edge", () => {
    for (let x = 4; x <= W - 5; x++) expect([at(x, 0), at(x, H - 1)]).toEqual([INK, INK]);
    for (let y = 4; y <= H - 5; y++) expect([at(0, y), at(W - 1, y)]).toEqual([INK, INK]);
  });

  it("has two hinge knuckles at the top and a handle at the bottom", () => {
    // A knuckle is outlined in ink, lit on top and shaded below.
    expect([at(24, 5), at(30, 6), at(30, 7), at(146, 6)]).toEqual([INK, MIST, SHADE, MIST]);
    expect([at(75, H - 12), at(90, H - 10)]).toEqual([INK, SAGE]);
  });

  it("shows two diagonal glass reflections as stripes on every other diagonal", () => {
    // x + y in [60, 74) and [96, 102): even diagonals are sage, odd ones stay shade.
    expect([at(50, 12), at(50, 13)]).toEqual([SAGE, SHADE]);
    expect([at(60, 36), at(60, 37)]).toEqual([SAGE, SHADE]);
    expect([at(60, 42), at(60, 43)]).toEqual([SHADE, SHADE]);
  });
});
