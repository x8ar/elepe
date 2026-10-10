// @vitest-environment node
import { describe, expect, it } from "vitest";

import { decodeIco } from "./ico.mjs";
import {
  ICO_SIZES,
  ICON_PLAN,
  MASTER_SIZES,
  TAURI_PNGS,
  iconImages,
  iconOutputs,
  upscale,
} from "./icon.mjs";
import { pixelHash } from "./png.mjs";
import { palette, solid, type Image } from "./testbed";

/** A 2x2 image with four distinct values, one of them transparent. */
const quad = (): Image => ({
  width: 2,
  height: 2,
  data: Uint8Array.from([
    ...palette[0]!.rgb, 255, ...palette[1]!.rgb, 255,
    ...palette[2]!.rgb, 255, 0, 0, 0, 0,
  ]),
});

const colours = ({ data }: Image) => {
  const found = new Set<string>();
  for (let i = 0; i < data.length; i += 4) found.add(data.subarray(i, i + 4).join(","));
  return found;
};

/** One master per size, each a different tone so the source of an output is visible. */
const masters = () =>
  new Map(MASTER_SIZES.map((size: number, n: number) => [size, solid(size, size, n % 4)]));

describe("upscale", () => {
  it("repeats every pixel into a factor x factor block", () => {
    const big = upscale(quad(), 3);
    expect([big.width, big.height]).toEqual([6, 6]);
    for (let y = 0; y < 6; y++) {
      for (let x = 0; x < 6; x++) {
        const from = (Math.floor(y / 3) * 2 + Math.floor(x / 3)) * 4;
        const to = (y * 6 + x) * 4;
        expect(Array.from(big.data.subarray(to, to + 4))).toEqual(
          Array.from(quad().data.subarray(from, from + 4)),
        );
      }
    }
  });

  it("adds no colour and keeps factor 1 identical", () => {
    expect(colours(upscale(quad(), 8))).toEqual(colours(quad()));
    expect(upscale(quad(), 1)).toEqual(quad());
  });

  it.each([0, 1.5, -2])("refuses the factor %s", (factor) => {
    expect(() => upscale(quad(), factor)).toThrow(/whole number/);
  });
});

describe("the icon size plan", () => {
  it("draws 16, 20, 24, 30, 32 and 36 by hand", () => {
    expect(MASTER_SIZES).toEqual([16, 20, 24, 30, 32, 36]);
  });

  it("derives every other size from one master by a whole factor", () => {
    const derived = Object.fromEntries(
      ICON_PLAN.filter(({ factor }: { factor: number }) => factor > 1).map(
        ({ size, master, factor }: { size: number; master: number; factor: number }) => [
          size,
          [master, factor],
        ],
      ),
    );
    expect(derived).toEqual({
      40: [20, 2],
      48: [24, 2],
      60: [30, 2],
      64: [32, 2],
      72: [36, 2],
      96: [32, 3],
      128: [32, 4],
      256: [32, 8],
    });
    for (const { size, master, factor } of ICON_PLAN) expect(master * factor).toBe(size);
  });

  it("puts 32 first in the .ico (Tauri uses the first entry as the window icon)", () => {
    expect(ICO_SIZES).toEqual([32, 16, 20, 24, 30, 36, 40, 48, 60, 64, 72, 96, 256]);
  });

  it("names the PNGs that tauri.conf.json lists", () => {
    expect(TAURI_PNGS).toEqual({ "32x32.png": 32, "128x128.png": 128, "icon.png": 256 });
  });

  it("produces every planned size from the right master", () => {
    const source = masters();
    const images = iconImages(source);
    for (const { size, master, factor } of ICON_PLAN) {
      const image = images.get(size)!;
      expect([image.width, image.height]).toEqual([size, size]);
      expect(pixelHash(image)).toBe(pixelHash(upscale(source.get(master)!, factor)));
    }
  });

  it("assembles the .ico and the Tauri PNGs from those images", () => {
    const source = masters();
    const images = iconImages(source);
    const outputs = iconOutputs(source);
    expect(Object.keys(outputs).sort()).toEqual(["128x128.png", "32x32.png", "icon.ico", "icon.png"]);
    const entries = decodeIco(outputs["icon.ico"]);
    expect(entries.map(({ width }: { width: number }) => width)).toEqual(ICO_SIZES);
    for (const { width, image } of entries) {
      expect(pixelHash(image)).toBe(pixelHash(images.get(width)!));
    }
    for (const [file, size] of Object.entries(TAURI_PNGS)) {
      expect(pixelHash(outputs[file])).toBe(pixelHash(images.get(size)!));
    }
  });
});
