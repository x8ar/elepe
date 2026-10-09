// Shared fixtures for the art workspace tests: two tiny fake sheets and a
// temporary workspace (generated, retouched, review.json, sprites).
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { loadPalette } from "./palette.mjs";
import { pixelHash, writePng } from "./png.mjs";

export const palette = loadPalette();

export type Image = { width: number; height: number; data: Uint8Array };

/** An opaque image of one tone (0 = ink ... 3 = mist). */
export const solid = (width: number, height: number, tone: number): Image => ({
  width,
  height,
  data: Uint8Array.from({ length: width * height * 4 }, (_, i) =>
    i % 4 === 3 ? 255 : (palette[tone]?.rgb[i % 4] ?? 0),
  ),
});

export const LAYOUT = { size: { width: 200, height: 300 } };

/** `alpha` is one 2x2 frame; `beta` is three 2x2 frames in a row. */
export const SHEETS = [
  {
    name: "alpha",
    count: 1,
    frame: () => ({ w: 2, h: 2 }),
    anchor: () => ({ x: 1, y: 0 }),
    generate: () => solid(2, 2, 0),
  },
  {
    name: "beta",
    count: 3,
    frame: () => ({ w: 2, h: 2 }),
    anchor: () => ({ x: 0, y: 1 }),
    generate: () => solid(6, 2, 1),
  },
];

type Folder = "generated" | "retouched";

export function createBed() {
  const root = mkdtempSync(join(tmpdir(), "elepe-art-"));
  const dirs = {
    generated: join(root, "generated"),
    retouched: join(root, "retouched"),
    review: join(root, "review.json"),
    sprites: join(root, "sprites"),
  };
  return {
    dirs,
    root,
    /** Writes `<folder>/<name>.png`. */
    put(folder: Folder, name: string, image: Image) {
      mkdirSync(dirs[folder], { recursive: true });
      writePng(join(dirs[folder], `${name}.png`), image);
    },
    /** Writes review.json with these approvals (name -> image that was approved). */
    approve(approved: Record<string, Image>, date = "2026-10-09") {
      const sheets = Object.fromEntries(
        Object.entries(approved).map(([name, image]) => [name, { sha256: pixelHash(image), date }]),
      );
      writeFileSync(dirs.review, JSON.stringify({ sheets }));
    },
    cleanup: () => rmSync(root, { recursive: true, force: true }),
  };
}
