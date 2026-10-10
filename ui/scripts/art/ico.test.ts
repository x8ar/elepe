// @vitest-environment node
import { describe, expect, it } from "vitest";

import { decodeIco, encodeIco } from "./ico.mjs";
import { decodePng, pixelHash } from "./png.mjs";
import { solid, type Image } from "./testbed";

/** A square of one tone with a transparent top-left pixel, so payloads differ by content. */
function square(size: number, tone: number): Image {
  const image = solid(size, size, tone);
  image.data.fill(0, 0, 4);
  return image;
}

const u16 = (bytes: Buffer, at: number) => bytes.readUInt16LE(at);
const u32 = (bytes: Buffer, at: number) => bytes.readUInt32LE(at);

describe("encodeIco", () => {
  const images = [square(32, 0), square(16, 1), square(256, 3)];
  const ico = encodeIco(images);

  it("writes an ICONDIR header: reserved 0, type 1 (icon), the entry count", () => {
    expect([u16(ico, 0), u16(ico, 2), u16(ico, 4)]).toEqual([0, 1, 3]);
  });

  it("writes one 16-byte ICONDIRENTRY per image, in the given order, 256 stored as 0", () => {
    const entry = (n: number) => 6 + n * 16;
    expect([0, 1, 2].map((n) => [ico[entry(n)], ico[entry(n) + 1]])).toEqual([
      [32, 32],
      [16, 16],
      [0, 0],
    ]);
    for (const n of [0, 1, 2]) {
      const at = entry(n);
      // colour count 0, reserved 0, one plane, 32 bits per pixel
      expect([ico[at + 2], ico[at + 3], u16(ico, at + 4), u16(ico, at + 6)]).toEqual([0, 0, 1, 32]);
    }
  });

  it("lays the PNG payloads out back to back after the directory", () => {
    const sizes = [0, 1, 2].map((n) => u32(ico, 6 + n * 16 + 8));
    const offsets = [0, 1, 2].map((n) => u32(ico, 6 + n * 16 + 12));
    expect(offsets[0]).toBe(6 + 3 * 16);
    expect(offsets[1]).toBe(offsets[0]! + sizes[0]!);
    expect(offsets[2]).toBe(offsets[1]! + sizes[1]!);
    expect(ico.length).toBe(offsets[2]! + sizes[2]!);
    for (const n of [0, 1, 2]) {
      const signature = ico.subarray(offsets[n]!, offsets[n]! + 8);
      expect(Array.from(signature)).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    }
  });

  it("stores payloads that decode to the exact pixels", () => {
    const offset = u32(ico, 6 + 16 + 12);
    const size = u32(ico, 6 + 16 + 8);
    expect(decodePng(ico.subarray(offset, offset + size))).toEqual(images[1]);
  });

  it("writes the same bytes every time", () => {
    expect(encodeIco(images).equals(ico)).toBe(true);
  });

  it.each([
    ["no image", []],
    ["a non-square image", [solid(16, 8, 0)]],
    ["an image larger than 256", [square(257, 0)]],
  ])("refuses %s", (_, list) => {
    expect(() => encodeIco(list as Image[])).toThrow(/ico:/);
  });
});

describe("decodeIco", () => {
  it("round-trips sizes and pixels in order", () => {
    const images = [square(32, 2), square(16, 0), square(256, 1)];
    const entries = decodeIco(encodeIco(images));
    expect(entries.map(({ width, height }) => [width, height])).toEqual([
      [32, 32],
      [16, 16],
      [256, 256],
    ]);
    expect(entries.map(({ image }) => pixelHash(image))).toEqual(images.map(pixelHash));
  });

  it("refuses a file that is not an icon or holds a non-PNG entry", () => {
    expect(() => decodeIco(Buffer.from([0, 0, 2, 0, 0, 0]))).toThrow(/ico:/);
    const ico = encodeIco([square(16, 0)]);
    ico.fill(0, 22, 30); // wipe the PNG signature of the only payload
    expect(() => decodeIco(ico)).toThrow(/ico:.*PNG/);
  });
});
