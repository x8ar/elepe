// @vitest-environment node
import { describe, expect, it } from "vitest";

import { findViolations, loadPalette } from "./palette.mjs";
import { pixelHash } from "./png.mjs";
import {
  rotateFrames,
  rotateNearest,
  rotsprite,
  scale2x,
  scaleUp,
} from "./rotsprite.mjs";

type Image = { width: number; height: number; data: Uint8Array };
const palette = loadPalette();
const [INK, SAGE, MIST] = [0, 2, 3];

/** An image from rows of characters: `.` is clear, `0` to `3` are palette tones. */
function parse(rows: string[]): Image {
  const data = new Uint8Array(rows[0]!.length * rows.length * 4);
  rows.forEach((row, y) =>
    [...row].forEach((cell, x) => {
      if (cell !== ".") data.set([...palette[Number(cell)]!.rgb, 255], (y * row.length + x) * 4);
    }),
  );
  return { width: rows[0]!.length, height: rows.length, data };
}
const rowsOf = (image: Image) =>
  Array.from({ length: image.height }, (_, y) =>
    Array.from({ length: image.width }, (_v, x) => {
      const i = (y * image.width + x) * 4;
      if (image.data[i + 3] === 0) return ".";
      return String(palette.findIndex(({ rgb }: { rgb: number[] }) => rgb[0] === image.data[i]));
    }).join(""),
  );

/** A stand-in for the tonearm master: a 4 pixel bar down from the pivot with a head, on 64 by 128. */
function arm(): Image {
  const rows = Array.from({ length: 128 }, () => ".".repeat(64).split(""));
  for (let y = 12; y < 118; y++) for (let x = 30; x < 34; x++) rows[y]![x] = String(INK);
  for (let y = 108; y < 118; y++) for (let x = 27; x < 37; x++) rows[y]![x] = String(SAGE);
  for (let y = 12; y < 16; y++) for (let x = 30; x < 34; x++) rows[y]![x] = String(MIST);
  return parse(rows.map((row) => row.join("")));
}
const PIVOT = { x: 32, y: 14 };

describe("scale2x", () => {
  it("doubles the size and turns a lone pixel into a 2 by 2 block", () => {
    const big = scale2x(parse(["...", ".0.", "..."]));
    expect([big.width, big.height]).toEqual([6, 6]);
    expect(rowsOf(big)).toEqual(["......", "......", "..00..", "..00..", "......", "......"]);
  });

  it("fills in the step of a diagonal: the pixel next to two touching neighbours takes their tone", () => {
    const big = scale2x(parse(["0..", ".0.", "..0"]));
    // The empty pixel at (1, 0) has the line below and to its left: its lower left quarter fills in.
    expect(rowsOf(big).slice(0, 2).map((row) => row.slice(2, 4))).toEqual([".." , "0."]);
  });

  it("cuts each outer corner of a block by one subpixel and keeps its sides straight", () => {
    const rect = parse(["....", ".11.", ".11.", "...."]);
    expect(rowsOf(scale2x(rect))).toEqual([
      "........",
      "........",
      "...11...",
      "..1111..",
      "..1111..",
      "...11...",
      "........",
      "........",
    ]);
  });

  it("scales three times to eight times the size and rounds a lone pixel into a blob of its own tone", () => {
    const big = scaleUp(parse(["...", ".2.", "..."]), 3);
    expect([big.width, big.height]).toEqual([24, 24]);
    const painted = rowsOf(big).join("").replaceAll(".", "");
    expect(painted).toBe("2".repeat(painted.length));
    expect(painted.length).toBeLessThan(64);
    expect(painted.length).toBeGreaterThan(40);
  });
});

describe("rotateNearest", () => {
  const cross = parse([".....", "..0..", ".....", ".....", "....."]);
  const middle = { x: 2.5, y: 2.5 };

  it("leaves the image as it is at 0 degrees", () => {
    expect(rowsOf(rotateNearest(cross, 0, middle))).toEqual(rowsOf(cross));
  });

  it("turns clockwise on screen: a quarter turn takes the pixel above the pivot to its right", () => {
    expect(rowsOf(rotateNearest(cross, 90, middle))).toEqual([".....", ".....", "...0.", ".....", "....."]);
    expect(rowsOf(rotateNearest(cross, 180, middle))).toEqual([".....", ".....", ".....", "..0..", "....."]);
  });

  it("drops what turns out of the frame and leaves clear what nothing fills", () => {
    const turned = rotateNearest(parse(["0000", "....", "....", "...."]), 90, { x: 0, y: 0 });
    expect(rowsOf(turned).join("").replaceAll(".", "")).toBe("");
  });
});

describe("rotsprite", () => {
  it("keeps the size and the palette, and is the identity at 0 degrees for blocky art", () => {
    const master = arm();
    const same = rotsprite(master, palette, 0, PIVOT);
    expect([same.width, same.height]).toEqual([64, 128]);
    expect(pixelHash(same)).toBe(pixelHash(master));
    const turned = rotsprite(master, palette, 11, PIVOT);
    expect(findViolations(turned, palette)).toEqual([]);
    expect(pixelHash(turned)).not.toBe(pixelHash(master));
  });

  it("returns the master untouched for a turn of 0 degrees, even on a staircase that Scale2x would smooth", () => {
    const stairs = parse(["1231....", ".1231...", "..1231..", "..1231..", "...1231.", "...1231.", "...1231."]);
    const pivot = { x: 4, y: 3.5 };
    expect(pixelHash(rotsprite(stairs, palette, 0, pivot))).toBe(pixelHash(stairs));
    expect(pixelHash(rotsprite(stairs, palette, 360, pivot))).toBe(pixelHash(stairs));
    const strip = rotateFrames(stairs, palette, [0, 5], pivot);
    for (let y = 0; y < stairs.height; y++) {
      expect(Array.from(strip.data.subarray(y * strip.width * 4, (y * strip.width + 8) * 4))).toEqual(
        Array.from(stairs.data.subarray(y * 8 * 4, (y + 1) * 8 * 4)),
      );
    }
    expect(pixelHash(rotsprite(stairs, palette, 5, pivot))).not.toBe(pixelHash(stairs));
  });

  it("turns about the pivot: the top of the bar stays where it is", () => {
    for (const degrees of [-14, 7, 26]) {
      const turned = rotsprite(arm(), palette, degrees, PIVOT);
      const at = (x: number, y: number) => turned.data[(y * 64 + x) * 4 + 3];
      expect([degrees, at(31, 13), at(32, 13)]).toEqual([degrees, 255, 255]);
    }
  });

  it("is reproducible", () => {
    expect(pixelHash(rotsprite(arm(), palette, 9, PIVOT))).toBe(pixelHash(rotsprite(arm(), palette, 9, PIVOT)));
  });
});

describe("a strip of arm frames", () => {
  const thirteen = Array.from({ length: 13 }, (_, i) => 2 * i);
  it.each([
    ["13 frames (arm-down)", thirteen, 13],
    ["14 frames (arm-up)", [...thirteen, -14], 14],
  ])("holds %s that are distinct and in the palette", (_name, angles, count) => {
    const strip = rotateFrames(arm(), palette, angles as number[], PIVOT);
    expect([strip.width, strip.height]).toEqual([64 * (count as number), 128]);
    expect(findViolations(strip, palette)).toEqual([]);
    const frames = Array.from({ length: count as number }, (_, i) => {
      const data = new Uint8Array(64 * 128 * 4);
      for (let y = 0; y < 128; y++) {
        data.set(strip.data.subarray((y * strip.width + i * 64) * 4, (y * strip.width + (i + 1) * 64) * 4), y * 64 * 4);
      }
      return pixelHash({ width: 64, height: 128, data });
    });
    expect(new Set(frames).size).toBe(count);
  });
});
