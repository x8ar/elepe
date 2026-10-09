// @vitest-environment node
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";

import { decodePng, encodePng, pixelHash, readPng, writePng } from "./png.mjs";

const fixture = (name: string) => new URL(`./fixtures/${name}.png`, import.meta.url);
const scratch = mkdtempSync(join(tmpdir(), "elepe-png-"));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

/** A 2x1 image: one opaque pixel and one pixel with the given RGBA. */
const pair = (second: number[]) => ({
  width: 2,
  height: 1,
  data: Uint8Array.from([0x1c, 0x21, 0x1d, 255, ...second]),
});

describe("decodePng / encodePng", () => {
  it("decodes size and RGBA of a fixture", () => {
    const image = decodePng(readFileSync(fixture("in-palette")));
    expect([image.width, image.height]).toEqual([4, 4]);
    // (0,0) is ink, (3,3) is fully transparent.
    expect(Array.from(image.data.slice(0, 4))).toEqual([0x1c, 0x21, 0x1d, 255]);
    expect(image.data[(3 * 4 + 3) * 4 + 3]).toBe(0);
  });

  it("round-trips pixels exactly", () => {
    const image = readPng(fixture("off-palette"));
    expect(decodePng(encodePng(image))).toEqual(image);
  });

  it("writes the same bytes every time", () => {
    const image = readPng(fixture("in-palette"));
    const a = join(scratch, "a.png");
    const b = join(scratch, "b.png");
    writePng(a, image);
    writePng(b, image);
    expect(readFileSync(a).equals(readFileSync(b))).toBe(true);
    expect(readPng(a)).toEqual(image);
  });
});

describe("pixelHash", () => {
  it("is a SHA-256 of the pixels and pins the fixture", () => {
    expect(pixelHash(readPng(fixture("in-palette")))).toBe(
      "b61678417d560c0234034b523c79ecf2a659679988929468825d613ea1326cda",
    );
  });

  it("changes when one pixel changes", () => {
    expect(pixelHash(pair([0x4b, 0x57, 0x47, 255]))).not.toBe(
      pixelHash(pair([0x4b, 0x57, 0x48, 255])),
    );
  });

  it("depends on the image size, not only the bytes", () => {
    const wide = pair([0x4b, 0x57, 0x47, 255]);
    expect(pixelHash(wide)).not.toBe(pixelHash({ ...wide, width: 1, height: 2 }));
  });

  it("ignores the colour of fully transparent pixels", () => {
    expect(pixelHash(pair([0, 0, 0, 0]))).toBe(pixelHash(pair([200, 100, 50, 0])));
  });

  it("does not ignore the alpha of a coloured pixel", () => {
    expect(pixelHash(pair([0x4b, 0x57, 0x47, 255]))).not.toBe(
      pixelHash(pair([0x4b, 0x57, 0x47, 128])),
    );
  });
});
