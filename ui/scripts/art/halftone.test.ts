// @vitest-environment node
import { describe, expect, it } from "vitest";

import { CLEAR, MIST, SAGE, SHADE, createCanvas, findOrphans, fromImage, getPixel, setPixel, toImage } from "./draw.mjs";
import { MIN_RUN, halftoneCanvas, halftoneFrames, halftoneImage } from "./halftone.mjs";
import { findViolations, loadPalette } from "./palette.mjs";
import { pixelHash } from "./png.mjs";

type Canvas = ReturnType<typeof createCanvas>;
const palette = loadPalette();

/** A canvas from rows of text: "." is clear, digits are tone indices (0 ink, 1 shade, 2 sage, 3 mist). */
function parse(rows: string[]): Canvas {
  const c = createCanvas(rows[0]!.length, rows.length);
  rows.forEach((row, y) => [...row].forEach((cell, x) => cell !== "." && setPixel(c, x, y, Number(cell))));
  return c;
}

const show = (c: Canvas) =>
  Array.from({ length: c.height }, (_, y) =>
    Array.from({ length: c.width }, (_, x) => {
      const v = getPixel(c, x, y);
      return v === CLEAR ? "." : String(v);
    }).join(""),
  );

/** `rows` repeated `times` times. */
const stack = (rows: string[], times: number) => Array.from({ length: times }, () => rows).flat();

/** A body like the counterweight: an ink outline round a sage half and a shade half, with a mist glint. */
const BODY = [
  "0000000000",
  "0222211110",
  "0222211110",
  "0222211110",
  "0232211110",
  "0222211110",
  "0222211110",
  "0000000000",
];

describe("halftoneCanvas", () => {
  it("needs a run of three pixels on each side of a boundary", () => {
    expect(MIN_RUN).toBe(3);
  });

  it("turns a vertical boundary between wide regions into a half-and-half checker on the even (x + y) lattice", () => {
    // Sage cols 0 to 3, shade cols 4 to 7: the last sage and the first shade column mix.
    // Sage lands where x + y is even: x = 4 on even rows, x = 3 on odd rows.
    const out = halftoneCanvas(parse(stack(["22221111"], 6)));
    expect(show(out)).toEqual(stack(["22212111", "22221111"], 3));
  });

  it("does the same across a horizontal boundary", () => {
    const out = halftoneCanvas(parse([...stack(["222222"], 4), ...stack(["111111"], 4)]));
    expect(show(out)).toEqual([...stack(["222222"], 3), "121212", "212121", ...stack(["111111"], 3)]);
  });

  it("keeps the checker exactly half and half along the boundary", () => {
    const out = halftoneCanvas(parse(stack(["22221111"], 6)));
    const band = [3, 4].flatMap((x) => Array.from({ length: 6 }, (_, y) => getPixel(out, x, y)));
    expect(band.filter((tone) => tone === SAGE)).toHaveLength(6);
    expect(band.filter((tone) => tone === SHADE)).toHaveLength(6);
  });

  it.each([
    ["a 2 px sage side", "2211111"],
    ["a 2 px shade side", "2222211"],
    ["a 1 px sage line", "1121111"],
  ])("leaves %s alone", (_name, row) => {
    expect(show(halftoneCanvas(parse(stack([row], 5))))).toEqual(stack([row], 5));
  });

  it("dithers once both sides reach three pixels", () => {
    expect(show(halftoneCanvas(parse(stack(["222111"], 4))))).toEqual(stack(["222111", "221211"], 2));
  });

  it("leaves a 4 px tube with its solid bands (shade, mist, sage, shade)", () => {
    const tube = stack(["1321"], 12);
    expect(show(halftoneCanvas(parse(tube)))).toEqual(tube);
  });

  it("leaves a lone sage speck in a shade field, which is a thin feature", () => {
    const field = ["11111", "11111", "11211", "11111", "11111"];
    expect(show(halftoneCanvas(parse(field)))).toEqual(field);
  });

  it("never touches outlines, mist or clear pixels", () => {
    const before = parse(BODY);
    const after = halftoneCanvas(before);
    expect(show(after)).not.toEqual(BODY);
    for (let y = 0; y < before.height; y++) {
      for (let x = 0; x < before.width; x++) {
        const tone = getPixel(before, x, y);
        if (tone !== SAGE && tone !== SHADE) expect([x, y, getPixel(after, x, y)]).toEqual([x, y, tone]);
      }
    }
    expect(getPixel(after, 2, 4)).toBe(MIST);
  });

  it("measures the runs along the boundary's direction: a glint cuts the run on its own row", () => {
    // Row 4 of BODY has sage 1, mist, sage 2: neither side reaches 3 there.
    expect(show(halftoneCanvas(parse(BODY)))[4]).toBe("0232211110");
  });

  it("sends a checker pixel left without a neighbour of its tone back to the other tone", () => {
    // One row only: x = 2 would turn shade and x = 3 sage, a sage pixel with no sage neighbour.
    const out = halftoneCanvas(parse(["......", "222111", "......"]));
    expect(show(out)).toEqual(["......", "221111", "......"]);
    expect(findOrphans(out, SAGE)).toEqual([]);
    expect(findOrphans(out, SHADE)).toEqual([]);
  });

  it("does not change its input and is deterministic", () => {
    const input = parse(BODY);
    const copy = Uint8Array.from(input.px);
    const first = halftoneCanvas(input);
    expect(input.px).toEqual(copy);
    expect(first).not.toBe(input);
    expect(halftoneCanvas(input).px).toEqual(first.px);
  });
});

describe("halftoneImage", () => {
  const image = () => toImage(parse(BODY), palette);

  it("keeps the size and returns only palette tones and full transparency", () => {
    const out = halftoneImage(image(), palette);
    expect([out.width, out.height]).toEqual([10, 8]);
    expect(findViolations(out, palette)).toEqual([]);
  });

  it("does not touch transparent pixels", () => {
    const holed = parse(["....2222111", ".2222111111", "..222111111", "..222111111"]);
    const input = toImage(holed, palette);
    const out = halftoneImage(input, palette);
    for (let i = 0; i < input.data.length; i += 4) {
      if (input.data[i + 3] === 0) expect(Array.from(out.data.subarray(i, i + 4))).toEqual([0, 0, 0, 0]);
    }
    expect(pixelHash(out)).not.toBe(pixelHash(input));
  });

  it("is reproducible: pinned SHA-256 of the result", () => {
    const hash = pixelHash(halftoneImage(image(), palette));
    expect(pixelHash(halftoneImage(image(), palette))).toBe(hash);
    expect(hash).toBe("98a047eca8cd449ed96a2c31dd59ee7a6231d763c803870d529f65d615caaf86");
  });
});

describe("halftoneFrames", () => {
  it("treats each frame of a strip on its own, with the lattice starting at the frame's corner", () => {
    const frame = ["2221111", "2221111", "2221111", "2221111"];
    const single = halftoneImage(toImage(parse(frame), palette), palette);
    const strip = toImage(parse(frame.map((row) => row + row)), palette);
    const out = halftoneFrames(strip, palette, 7);
    expect(out.width).toBe(14);
    for (const index of [0, 1]) {
      expect(show(fromImage(out, palette)).map((row) => row.slice(index * 7, index * 7 + 7))).toEqual(
        show(fromImage(single, palette)),
      );
    }
  });

  it("makes no band across the join of two frames", () => {
    const strip = toImage(parse(stack(["22222" + "11111"], 4)), palette);
    expect(pixelHash(halftoneFrames(strip, palette, 5))).toBe(pixelHash(strip));
  });
});
