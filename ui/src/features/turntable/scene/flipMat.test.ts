// @vitest-environment node
import { fileURLToPath } from "node:url";

import { readPng } from "../../../../scripts/art/png.mjs";
import { flipShadowFrame } from "../motion/flipFrames";
import { layers } from "./layout";

const { w: SIZE } = layers.record;
const read = (name: string) => readPng(fileURLToPath(new URL(`../../../assets/sprites/${name}.png`, import.meta.url)));
const [flip, record] = [read("flip"), read("record")];

const opaque = (image: ReturnType<typeof read>, frame: number, x: number, y: number) =>
  image.data[(y * image.width + frame * SIZE + x) * 4 + 3] !== 0;

/**
 * The platter mat under a flipping record (R2-D8) is the `flip` sheet's 100 % shadow frame used as a mask over
 * `shade`. That is only the prototype's mat (a `shade` disc as big as the record) if the frame is the record's own
 * silhouette, pixel for pixel, with nothing past it.
 */
describe("the platter mat is the record's silhouette", () => {
  const MAT = flipShadowFrame(100);

  it("is a full frame of the flip sheet, record-sized", () => {
    expect(flip.width % SIZE).toBe(0);
    expect(flip.height).toBe(SIZE);
    expect(MAT).toBeLessThan(flip.width / SIZE);
  });

  it("covers every opaque pixel of the record, and nothing outside its outline", () => {
    for (let y = 0; y < SIZE; y++) {
      const [mat, disc] = [[] as number[], [] as number[]];
      for (let x = 0; x < SIZE; x++) {
        if (opaque(flip, MAT, x, y)) mat.push(x);
        if (opaque(record, 0, x, y)) disc.push(x);
      }
      expect(mat.length, `row ${y}`).toBeGreaterThan(0);
      // The same outline on every row, and solid between its ends: the label hole is filled, as the prototype's disc is.
      expect([y, mat[0], mat.at(-1)]).toEqual([y, disc[0], disc.at(-1)]);
      expect([y, mat.length]).toEqual([y, mat.at(-1)! - mat[0]! + 1]);
    }
  });

  it("stays inside the record's 125 px circle, so the strobe band beside it is never covered", () => {
    const mid = (SIZE - 1) / 2;
    for (let y = 0; y < SIZE; y++) {
      for (let x = 0; x < SIZE; x++) {
        if (opaque(flip, MAT, x, y)) expect(Math.hypot(x - mid, y - mid), `${x},${y}`).toBeLessThanOrEqual(mid + 0.5);
      }
    }
  });
});
