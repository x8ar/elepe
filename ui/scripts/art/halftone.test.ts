// @vitest-environment node
import { describe, expect, it } from "vitest";

import { CLEAR, MIST, SAGE, SHADE, createCanvas, findOrphans, fromImage, getPixel, setPixel, toImage } from "./draw.mjs";
import { MIN_RUN, MIN_SURFACE, MIN_THICKNESS, halftoneBand, halftoneCanvas, halftoneFrames, halftoneImage } from "./halftone.mjs";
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
  it("asks for a 5 x 5 opaque surface, runs of 3 across the boundary and a thickness of 2 along it", () => {
    expect([MIN_SURFACE, MIN_RUN, MIN_THICKNESS]).toEqual([5, 3, 2]);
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
    expect(show(halftoneCanvas(parse(stack(["222111"], 6))))).toEqual(stack(["222111", "221211"], 3));
  });

  it("needs a wide surface: the same boundary on a strip 4 px wide is left alone, on one 5 px wide it is dithered", () => {
    const strip = (width: number) => [...stack(["2".repeat(width)], 3), ...stack(["1".repeat(width)], 3)];
    expect(show(halftoneCanvas(parse(strip(4))))).toEqual(strip(4));
    expect(show(halftoneCanvas(parse(strip(5))))).toEqual(["22222", "22222", "21212", "12121", "11111", "11111"]);
  });

  it("leaves the end of a 1 px line that meets a wide area", () => {
    const line = ["1112222", "2222222", "2222222", "2222222", "2222222"];
    expect(show(halftoneCanvas(parse(line)))).toEqual(line);
  });

  it("leaves a 4 px tube with its solid bands (shade, mist, sage, shade)", () => {
    const tube = stack(["1321"], 12);
    expect(show(halftoneCanvas(parse(tube)))).toEqual(tube);
  });

  it("leaves the tube alone where it steps sideways, although its long bands then meet end to end", () => {
    // The shade edge of the upper part sits on top of the sage band of the lower part: two long, 1 px wide stripes.
    const stepped = [...stack(["1321...."], 4), ...stack([".1321..."], 4), ...stack(["..1321.."], 4)];
    expect(show(halftoneCanvas(parse(stepped)))).toEqual(stepped);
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

  it("needs the block to be whole: a glint cuts the sage block on its own row", () => {
    // Row 4 of BODY has sage, mist, sage: no 3 x 3 block of sage reaches that row's boundary.
    expect(show(halftoneCanvas(parse(BODY)))[4]).toBe("0232211110");
  });

  it("never leaves a checker pixel without a neighbour of its tone", () => {
    // A seeded scatter of smooth sage and shade fields, so that every kind of boundary turns up.
    let seed = 11;
    const random = () => (seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296;
    let banded = 0;
    for (let n = 0; n < 400; n++) {
      const [a, b, k, p] = [random() * 6, random() * 6, 0.3 + random() * 0.6, random() * 6];
      const field = createCanvas(12, 12);
      for (let y = 0; y < 12; y++) {
        for (let x = 0; x < 12; x++) {
          const level = Math.sin(a + x * k) + Math.cos(b + y * k * 0.8) + Math.sin(p + (x + y) * 0.4) + (random() - 0.5) * 0.5;
          setPixel(field, x, y, level > 0 ? SAGE : SHADE);
        }
      }
      const band = halftoneBand(field);
      banded += band.length > 0 ? 1 : 0;
      const out = halftoneCanvas(field);
      const orphans = new Set([...findOrphans(out, SAGE), ...findOrphans(out, SHADE)].map(([x, y]) => `${x},${y}`));
      for (const [x, y] of band) expect([n, x, y, orphans.has(`${x},${y}`)]).toEqual([n, x, y, false]);
    }
    expect(banded).toBeGreaterThan(40);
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

describe("halftoneCanvas with a mask (G2 round 2)", () => {
  const FIELD = stack(["22221111"], 6);
  /** The mask as the indices (y * width + x) of the pixels the pass may change. */
  const indices = (...points: Array<[number, number]>) => new Set(points.map(([x, y]) => y * 8 + x));

  it("changes only the masked pixels: every other pixel stays as it was", () => {
    const canvas = parse(FIELD);
    const plain = halftoneCanvas(canvas);
    const only = indices([4, 0], [3, 1], [4, 2]);
    const out = halftoneCanvas(canvas, { only });
    for (let y = 0; y < canvas.height; y++) {
      for (let x = 0; x < canvas.width; x++) {
        const expected = only.has(y * 8 + x) ? getPixel(plain, x, y) : getPixel(canvas, x, y);
        expect(getPixel(out, x, y), `${x},${y}`).toBe(expected);
      }
    }
    // Some pixel of the mask did change, so the test sees the pass at work.
    expect([...only].some((i) => out.px[i] !== canvas.px[i])).toBe(true);
  });

  it("changes nothing when the mask is empty", () => {
    const canvas = parse(FIELD);
    expect(show(halftoneCanvas(canvas, { only: new Set() }))).toEqual(show(canvas));
  });

  it("behaves as today without a mask, or with an options object that has none", () => {
    const canvas = parse(FIELD);
    expect(show(halftoneCanvas(canvas, {}))).toEqual(show(halftoneCanvas(canvas)));
    expect(show(halftoneCanvas(canvas, { only: undefined }))).toEqual(show(halftoneCanvas(canvas)));
  });

  it("still reads the whole canvas to find the boundary: a mask on one side of it is enough", () => {
    const out = halftoneCanvas(parse(FIELD), { only: indices([4, 0], [4, 2], [4, 4]) });
    // Only the shade side's pixels that the pass turns sage change: the sage side (x = 3) keeps its tone on every row.
    expect(show(out)).toEqual(["22222111", "22221111", "22222111", "22221111", "22222111", "22221111"]);
  });

  it("does not change its input", () => {
    const canvas = parse(FIELD);
    const before = show(canvas);
    halftoneCanvas(canvas, { only: indices([4, 0]) });
    expect(show(canvas)).toEqual(before);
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
    const holed = parse(["....2222111", ".2222111111", "..222111111", "..222111111", "..222111111", "..222111111"]);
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
    const frame = stack(["2221111"], 6);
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
    const strip = toImage(parse(stack(["22222" + "11111"], 6)), palette);
    expect(pixelHash(halftoneFrames(strip, palette, 5))).toBe(pixelHash(strip));
  });
});
