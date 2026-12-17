// @vitest-environment node
import { describe, expect, it } from "vitest";

import {
  BAYER4,
  CLEAR,
  INK,
  MIST,
  SAGE,
  SHADE,
  bevel,
  circlePoints,
  createCanvas,
  discMask,
  dropOrphans,
  ditherMask,
  edgeMask,
  ellipseMask,
  ellipsePoints,
  erode,
  fillMask,
  findDoubled,
  findOrphans,
  fromImage,
  getPixel,
  intersect,
  raise,
  rectMask,
  roundMask,
  setPixel,
  sink,
  strokeMask,
  subtract,
  toImage,
} from "./draw.mjs";
import { loadPalette } from "./palette.mjs";

type Canvas = ReturnType<typeof createCanvas>;

/** The canvas as text: "." is clear, digits are tone indices. */
const show = (c: Canvas) =>
  Array.from({ length: c.height }, (_, y) =>
    Array.from({ length: c.width }, (_, x) => {
      const v = getPixel(c, x, y);
      return v === CLEAR ? "." : String(v);
    }).join(""),
  );

/** Strokes the outline of a shape, as `1`. */
const outline = (w: number, h: number, shape: (c: Canvas) => Uint8Array) => {
  const c = createCanvas(w, h);
  strokeMask(c, shape(c), SHADE);
  return c;
};

describe("canvas", () => {
  it("starts clear and stores tones", () => {
    const c = createCanvas(3, 2);
    expect(show(c)).toEqual(["...", "..."]);
    setPixel(c, 2, 1, MIST);
    setPixel(c, 0, 0, INK);
    expect(show(c)).toEqual(["0..", "..3"]);
  });

  it("ignores writes outside and reads clear there", () => {
    const c = createCanvas(2, 2);
    setPixel(c, -1, 0, INK);
    setPixel(c, 0, 2, INK);
    setPixel(c, 2, 0, INK);
    expect(show(c)).toEqual(["..", ".."]);
    expect(getPixel(c, 5, 5)).toBe(CLEAR);
  });
});

describe("circles", () => {
  it("draws the midpoint circle of radius 2 pixel for pixel", () => {
    expect(show(outline(5, 5, (c) => discMask(c, 2, 2, 2)))).toEqual([
      ".111.",
      "1...1",
      "1...1",
      "1...1",
      ".111.",
    ]);
  });

  it("draws the midpoint circle of radius 3 pixel for pixel", () => {
    expect(show(outline(7, 7, (c) => discMask(c, 3, 3, 3)))).toEqual([
      "..111..",
      ".1...1.",
      "1.....1",
      "1.....1",
      "1.....1",
      ".1...1.",
      "..111..",
    ]);
  });

  it("fills the disc with a scanline per row", () => {
    const c = createCanvas(7, 7);
    fillMask(c, discMask(c, 3, 3, 3), SAGE);
    expect(show(c)).toEqual([
      "..222..",
      ".22222.",
      "2222222",
      "2222222",
      "2222222",
      ".22222.",
      "..222..",
    ]);
  });

  it("lists each point once, with no negative zero", () => {
    const points = circlePoints(2);
    expect(points).toHaveLength(12);
    expect(points[0]).toEqual([-1, -2]);
    expect(points.some(([x, y]: number[]) => Object.is(x, -0) || Object.is(y, -0))).toBe(false);
  });

  it("is the same circle whether outlined or taken as the edge of its disc", () => {
    for (let r = 1; r <= 40; r++) {
      const c = createCanvas(2 * r + 3, 2 * r + 3);
      const edge = edgeMask(c, discMask(c, r + 1, r + 1, r));
      const ring = createCanvas(c.width, c.height);
      for (const [dx, dy] of circlePoints(r)) setPixel(ring, r + 1 + dx, r + 1 + dy, 1);
      expect(Array.from(edge)).toEqual(Array.from(ring.px, (v: number) => (v === 1 ? 1 : 0)));
    }
  });

  it("has no orphan and no doubled corner pixel for any radius", () => {
    for (let r = 2; r <= 70; r++) {
      const c = outline(2 * r + 3, 2 * r + 3, (cv) => discMask(cv, r + 1, r + 1, r));
      expect([r, findOrphans(c, SHADE)]).toEqual([r, []]);
      expect([r, findDoubled(c, SHADE)]).toEqual([r, []]);
    }
  });

  it("is symmetric in both axes and across the diagonal", () => {
    const r = 31;
    const c = outline(2 * r + 3, 2 * r + 3, (cv) => discMask(cv, r + 1, r + 1, r));
    const n = c.width - 1;
    for (let y = 0; y <= n; y++) {
      for (let x = 0; x <= n; x++) {
        const v = getPixel(c, x, y);
        expect(getPixel(c, n - x, y)).toBe(v);
        expect(getPixel(c, x, n - y)).toBe(v);
        expect(getPixel(c, y, x)).toBe(v);
      }
    }
  });

  it("clips a disc at the canvas edge without wrapping", () => {
    const c = createCanvas(4, 4);
    fillMask(c, discMask(c, 0, 0, 2), INK);
    expect(show(c)).toEqual(["000.", "000.", "00..", "...."]);
  });
});

describe("round shapes of any diameter", () => {
  it("is the midpoint disc for an odd diameter, on a pixel", () => {
    for (const d of [3, 5, 27, 39, 85, 93, 125]) {
      const c = createCanvas(127, 127);
      expect([d, Array.from(roundMask(c, 62, 62, d))]).toEqual([d, Array.from(discMask(c, 62, 62, (d - 1) / 2))]);
    }
  });

  it("draws the even circle of diameter 4 and of diameter 6 pixel for pixel, on the middle of four pixels", () => {
    expect(show(outline(6, 6, (c) => roundMask(c, 2.5, 2.5, 4)))).toEqual([
      "......",
      "..11..",
      ".1..1.",
      ".1..1.",
      "..11..",
      "......",
    ]);
    expect(show(outline(8, 8, (c) => roundMask(c, 3.5, 3.5, 6)))).toEqual([
      "........",
      "..1111..",
      ".1....1.",
      ".1....1.",
      ".1....1.",
      ".1....1.",
      "..1111..",
      "........",
    ]);
  });

  it("keeps the pixels whose centres lie within half the diameter of the middle, and no others", () => {
    for (const d of [4, 26, 32, 36, 38, 82, 104, 114, 122]) {
      const c = createCanvas(125, 125);
      const mask = roundMask(c, 61.5, 61.5, d);
      for (let y = 0; y < 125; y++) {
        for (let x = 0; x < 125; x++) {
          const inside = (x - 61.5) ** 2 + (y - 61.5) ** 2 <= (d / 2) ** 2;
          if (mask[y * 125 + x] !== (inside ? 1 : 0)) expect([d, x, y, mask[y * 125 + x]]).toEqual([d, x, y, inside ? 1 : 0]);
        }
      }
    }
  });

  it("is d pixels across in both directions, symmetric in both axes and across the diagonal, whatever the parity", () => {
    for (const d of [4, 6, 26, 27, 32, 36, 38, 39, 82, 85, 93, 104, 114, 122, 125]) {
      const c = createCanvas(125, 125);
      const mid = d % 2 === 0 ? 61.5 : 62;
      const mask = roundMask(c, mid, mid, d);
      const at = (x: number, y: number) => mask[y * 125 + x];
      const columns = new Set<number>();
      const rows = new Set<number>();
      mask.forEach((v: number, i: number) => v === 1 && (columns.add(i % 125), rows.add(Math.floor(i / 125))));
      expect([d, columns.size, rows.size]).toEqual([d, d, d]);
      for (let y = 0; y < 125; y++) {
        for (let x = 0; x < 125; x++) {
          const [mx, my] = d % 2 === 0 ? [123 - x, 123 - y] : [124 - x, 124 - y];
          const inside = (px: number, py: number) => (px < 0 || py < 0 || px > 124 || py > 124 ? 0 : at(px, py));
          if (at(x, y) !== inside(mx, y) || at(x, y) !== inside(x, my) || at(x, y) !== at(y, x)) {
            expect([d, x, y]).toEqual("symmetric");
          }
        }
      }
    }
  });

  it("has an outline with no orphan and no doubled corner pixel at any diameter", () => {
    for (let d = 3; d <= 126; d++) {
      const mid = (d - 1) / 2 + 1;
      const c = outline(d + 2, d + 2, (cv) => roundMask(cv, mid, mid, d));
      expect([d, findOrphans(c, SHADE)]).toEqual([d, []]);
      expect([d, findDoubled(c, SHADE)]).toEqual([d, []]);
    }
  });
});

describe("ellipses", () => {
  it("draws the midpoint ellipse 4 by 2 pixel for pixel", () => {
    expect(show(outline(9, 5, (c) => ellipseMask(c, 4, 2, 4, 2)))).toEqual([
      "..11111..",
      ".1.....1.",
      "1.......1",
      ".1.....1.",
      "..11111..",
    ]);
  });

  it("covers its radii exactly and is symmetric", () => {
    const points = ellipsePoints(9, 4);
    const xs = points.map(([x]: number[]) => x as number);
    const ys = points.map(([, y]: number[]) => y as number);
    expect([Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]).toEqual([
      -9, 9, -4, 4,
    ]);
    const key = (x: number, y: number) => `${x},${y}`;
    const set = new Set(points.map(([x, y]: number[]) => key(x as number, y as number)));
    for (const [x, y] of points) {
      expect(set.has(key(-(x as number) + 0, y as number))).toBe(true);
      expect(set.has(key(x as number, -(y as number) + 0))).toBe(true);
    }
  });

  it("stays clean for many radii", () => {
    for (const [rx, ry] of [
      [5, 3],
      [12, 5],
      [20, 9],
      [30, 30],
      [7, 18],
    ]) {
      const c = outline(2 * rx! + 3, 2 * ry! + 3, (cv) =>
        ellipseMask(cv, rx! + 1, ry! + 1, rx!, ry!),
      );
      expect([rx, ry, findOrphans(c, SHADE)]).toEqual([rx, ry, []]);
      expect([rx, ry, findDoubled(c, SHADE)]).toEqual([rx, ry, []]);
    }
  });

  it("draws a flat ellipse as a line", () => {
    const c = createCanvas(7, 3);
    fillMask(c, ellipseMask(c, 3, 1, 3, 0), INK);
    expect(show(c)).toEqual([".......", "0000000", "......."]);
  });
});

describe("rectangles with stepped corners", () => {
  it("draws a plain rectangle outline", () => {
    expect(show(outline(4, 3, (c) => rectMask(c, 0, 0, 4, 3)))).toEqual(["1111", "1..1", "1111"]);
  });

  it("cuts each corner with a one pixel diagonal step", () => {
    expect(show(outline(6, 5, (c) => rectMask(c, 0, 0, 6, 5, 2)))).toEqual([
      "..11..",
      ".1..1.",
      "1....1",
      ".1..1.",
      "..11..",
    ]);
  });

  it("makes a larger cut with the same clean diagonal", () => {
    const c = outline(10, 8, (cv) => rectMask(cv, 0, 0, 10, 8, 3));
    expect(show(c)).toEqual([
      "...1111...",
      "..1....1..",
      ".1......1.",
      "1........1",
      "1........1",
      ".1......1.",
      "..1....1..",
      "...1111...",
    ]);
    expect(findDoubled(c, SHADE)).toEqual([]);
  });

  it("places the rectangle at an offset", () => {
    const c = createCanvas(5, 4);
    fillMask(c, rectMask(c, 1, 1, 3, 2), MIST);
    expect(show(c)).toEqual([".....", ".333.", ".333.", "....."]);
  });
});

describe("mask algebra", () => {
  it("subtracts and intersects shapes", () => {
    const c = createCanvas(7, 7);
    // Radius 1 is a plus: the 3 by 3 ring loses its corners.
    const ring = subtract(discMask(c, 3, 3, 3), discMask(c, 3, 3, 1));
    fillMask(c, ring, INK);
    expect(show(c)).toEqual([
      "..000..",
      ".00000.",
      "000.000",
      "00...00",
      "000.000",
      ".00000.",
      "..000..",
    ]);
    const d = createCanvas(4, 1);
    fillMask(d, intersect(rectMask(d, 0, 0, 3, 1), rectMask(d, 1, 0, 3, 1)), SAGE);
    expect(show(d)).toEqual([".22."]);
  });

  it("finds the edge as the pixels with a 4-neighbour outside, and erodes it away", () => {
    const c = createCanvas(5, 5);
    const square = rectMask(c, 0, 0, 5, 5);
    fillMask(c, erode(c, square), MIST);
    expect(show(c)).toEqual([".....", ".333.", ".333.", ".333.", "....."]);
    expect(Array.from(edgeMask(c, square)).reduce((a: number, b: number) => a + b, 0)).toBe(16);
  });
});

describe("bevel", () => {
  it("lights the top and left, shades the bottom and right, and blends the corners", () => {
    const c = createCanvas(5, 5);
    bevel(c, rectMask(c, 0, 0, 5, 5), { light: MIST, dark: INK, mid: SAGE });
    expect(show(c)).toEqual(["33332", "3...0", "3...0", "3...0", "20000"]);
  });

  it("is symmetric across the diagonal", () => {
    const c = createCanvas(9, 9);
    bevel(c, rectMask(c, 0, 0, 9, 9), { light: MIST, dark: INK, mid: SAGE });
    for (let y = 0; y < 9; y++) {
      for (let x = 0; x < 9; x++) expect(getPixel(c, y, x)).toBe(getPixel(c, x, y));
    }
  });

  it("follows a stepped corner: light on the upper left, mid across the other two", () => {
    const c = createCanvas(10, 8);
    bevel(c, rectMask(c, 0, 0, 10, 8, 3), { light: MIST, dark: INK, mid: SAGE });
    expect(show(c)).toEqual([
      "...3332...",
      "..3....2..",
      ".3......2.",
      "3........2",
      "2........0",
      ".2......0.",
      "..2....0..",
      "...2000...",
    ]);
  });

  it("bevels a disc: light on the upper left arc, shade on the lower right arc", () => {
    const c = createCanvas(7, 7);
    bevel(c, discMask(c, 3, 3, 3), { light: MIST, dark: INK, mid: SAGE });
    expect(show(c)).toEqual([
      "..332..",
      ".3...2.",
      "3.....2",
      "3.....0",
      "2.....0",
      ".2...0.",
      "..200..",
    ]);
  });
});

describe("bevel of a round shape", () => {
  it("agrees with the plain rule on a small disc", () => {
    const c = createCanvas(7, 7);
    bevel(c, discMask(c, 3, 3, 3), { light: MIST, dark: INK, mid: SAGE, centre: [3, 3] });
    expect(show(c)).toEqual([
      "..332..",
      ".3...2.",
      "3.....2",
      "3.....0",
      "2.....0",
      ".2...0.",
      "..200..",
    ]);
  });

  it("draws clean arcs on a large disc: light upper left, dark lower right, no stray pixel", () => {
    const r = 31;
    const mid = r + 1;
    const c = createCanvas(2 * mid + 1, 2 * mid + 1);
    bevel(c, discMask(c, mid, mid, r), { light: MIST, dark: INK, mid: SAGE, centre: [mid, mid] });
    for (const tone of [MIST, INK, SAGE]) expect([tone, findOrphans(c, tone)]).toEqual([tone, []]);
    for (let y = 0; y < c.height; y++) {
      for (let x = 0; x < c.width; x++) {
        if (getPixel(c, x, y) === MIST) expect(x + y).toBeLessThan(2 * mid);
        if (getPixel(c, x, y) === INK) expect(x + y).toBeGreaterThan(2 * mid);
      }
    }
  });

  it("is symmetric across the diagonal", () => {
    const c = createCanvas(41, 41);
    bevel(c, discMask(c, 20, 20, 19), { light: MIST, dark: INK, mid: SAGE, centre: [20, 20] });
    for (let y = 0; y < 41; y++) {
      for (let x = 0; x < 41; x++) expect(getPixel(c, y, x)).toBe(getPixel(c, x, y));
    }
  });
});

describe("bevel of a squashed round shape", () => {
  /** The circle of radius 19 squashed to a third of its width: 13 columns on the middle of column 7. */
  const squashed = () => {
    const c = createCanvas(15, 41);
    return { c, mask: ellipseMask(c, 7, 20, 6, 19) };
  };
  const tone = (dx: number, dy: number) => {
    const facing = (dx + dy) / (Math.SQRT2 * Math.hypot(dx, dy));
    return facing < -0.5 ? MIST : facing > 0.5 ? INK : SAGE;
  };

  it("lights each pixel by its angle before the squash, as the circle it was squashed from", () => {
    const { c, mask } = squashed();
    bevel(c, mask, { light: MIST, dark: INK, mid: SAGE, centre: [7, 20], squash: 1 / 3 });
    const edge = edgeMask(c, mask);
    let lit = 0;
    for (let y = 0; y < c.height; y++) {
      for (let x = 0; x < c.width; x++) {
        if (edge[y * c.width + x] === 0) continue;
        expect([x, y, getPixel(c, x, y)]).toEqual([x, y, tone((x - 7) / (1 / 3), y - 20)]);
        lit++;
      }
    }
    expect(lit).toBeGreaterThan(60);
  });

  it("differs from the unsquashed rule, which lights a narrow shape from above on both sides", () => {
    const [plain, squash] = [squashed(), squashed()];
    bevel(plain.c, plain.mask, { light: MIST, dark: INK, mid: SAGE, centre: [7, 20] });
    bevel(squash.c, squash.mask, { light: MIST, dark: INK, mid: SAGE, centre: [7, 20], squash: 1 / 3 });
    // The top right of the squashed shape is lit by the plain rule and a blend by the squashed one,
    // and its lower left, a blend by the plain rule, is lit by the squashed one.
    expect([getPixel(plain.c, 9, 2), getPixel(squash.c, 9, 2)]).toEqual([MIST, SAGE]);
    expect([getPixel(plain.c, 1, 22), getPixel(squash.c, 1, 22)]).toEqual([SAGE, MIST]);
    // The left side is lit and the right side shaded at the middle row either way.
    expect([getPixel(squash.c, 1, 20), getPixel(squash.c, 13, 20)]).toEqual([MIST, INK]);
  });

  it("leaves a squash of 1 as the plain rule, and raise passes it on", () => {
    const [a, b] = [createCanvas(41, 41), createCanvas(41, 41)];
    bevel(a, discMask(a, 20, 20, 19), { light: MIST, dark: INK, mid: SAGE, centre: [20, 20] });
    bevel(b, discMask(b, 20, 20, 19), { light: MIST, dark: INK, mid: SAGE, centre: [20, 20], squash: 1 });
    expect(Array.from(b.px)).toEqual(Array.from(a.px));
    const [raised, built] = [squashed(), squashed()];
    const options = { light: MIST, dark: INK, mid: SAGE, centre: [7, 20], squash: 1 / 3 };
    raise(raised.c, raised.mask, { fill: SHADE, ...options });
    fillMask(built.c, built.mask, SHADE);
    strokeMask(built.c, built.mask, INK);
    bevel(built.c, erode(built.c, built.mask), options);
    expect(Array.from(raised.c.px)).toEqual(Array.from(built.c.px));
  });
});

describe("raise and sink", () => {
  const six = () => {
    const c = createCanvas(6, 6);
    return { c, mask: rectMask(c, 0, 0, 6, 6) };
  };

  it("raises a shape: outline, lit upper left, shaded lower right", () => {
    const { c, mask } = six();
    raise(c, mask, { fill: SAGE, light: MIST, dark: SHADE });
    expect(show(c)).toEqual(["000000", "033320", "032210", "032210", "021110", "000000"]);
  });

  it("sinks a shape: the same outline, lit on the opposite sides", () => {
    const { c, mask } = six();
    sink(c, mask, { fill: SAGE, shadow: SHADE, lip: MIST });
    expect(show(c)).toEqual(["000000", "011120", "012230", "012230", "023330", "000000"]);
  });

  it("blends the two corners that face both ways into the given tone", () => {
    const { c, mask } = six();
    raise(c, mask, { fill: SAGE, light: MIST, dark: SHADE, mid: INK });
    expect([getPixel(c, 4, 1), getPixel(c, 1, 4)]).toEqual([INK, INK]);
  });
});

describe("ordered dither", () => {
  it("uses the Bayer 4x4 matrix", () => {
    expect(BAYER4.flat().sort((a: number, b: number) => a - b)).toEqual(
      Array.from({ length: 16 }, (_, i) => i),
    );
  });

  const dither = (level: number, w = 4, h = 4) => {
    const c = createCanvas(w, h);
    ditherMask(c, rectMask(c, 0, 0, w, h), { dark: INK, light: MIST, level });
    return show(c);
  };

  it("fills one tone at level 0 and the other at level 16", () => {
    expect(dither(0)).toEqual(["0000", "0000", "0000", "0000"]);
    expect(dither(16)).toEqual(["3333", "3333", "3333", "3333"]);
  });

  it("makes a checkerboard at level 8", () => {
    expect(dither(8)).toEqual(["3030", "0303", "3030", "0303"]);
  });

  it("spreads level 4 as an even lattice", () => {
    expect(dither(4)).toEqual(["3030", "0000", "3030", "0000"]);
  });

  it("anchors the pattern to the canvas, so neighbours continue it", () => {
    const c = createCanvas(8, 4);
    ditherMask(c, rectMask(c, 0, 0, 4, 4), { dark: INK, light: MIST, level: 8 });
    ditherMask(c, rectMask(c, 4, 0, 4, 4), { dark: INK, light: MIST, level: 8 });
    expect(show(c)).toEqual(["30303030", "03030303", "30303030", "03030303"]);
  });

  it("leaves pixels outside the mask alone", () => {
    const c = createCanvas(4, 2);
    ditherMask(c, rectMask(c, 1, 0, 2, 2), { dark: INK, light: MIST, level: 16 });
    expect(show(c)).toEqual([".33.", ".33."]);
  });
});

describe("outline checks", () => {
  const draw = (rows: string[]) => {
    const c = createCanvas(rows[0]!.length, rows.length);
    rows.forEach((row, y) => [...row].forEach((ch, x) => ch === "#" && setPixel(c, x, y, SHADE)));
    return c;
  };

  it("finds a pixel with no neighbour of its own tone", () => {
    expect(findOrphans(draw(["#....", ".....", "..##."]), SHADE)).toEqual([[0, 0]]);
  });

  it("counts a diagonal neighbour as connected", () => {
    expect(findOrphans(draw(["#.", ".#"]), SHADE)).toEqual([]);
  });

  it("drops the pixels with no neighbour of their tone and counts them", () => {
    const c = draw(["#....", ".....", "..##.", "....#"]);
    expect(dropOrphans(c, SHADE, INK)).toBe(1);
    expect(show(c)).toEqual(["0....", ".....", "..11.", "....1"]);
  });

  it("keeps diagonal pairs, leaves other tones alone and reports zero when nothing is stray", () => {
    const c = draw(["#.", ".#"]);
    setPixel(c, 1, 0, MIST);
    expect(dropOrphans(c, SHADE, INK)).toBe(0);
    expect(show(c)).toEqual(["13", ".1"]);
  });

  it("finds corner pixels that double a diagonal step", () => {
    expect(findDoubled(draw(["##.", ".#.", ".##"]), SHADE)).toEqual([
      [1, 0],
      [1, 2],
    ]);
    expect(findDoubled(draw(["#..", "##.", ".#."]), SHADE)).toEqual([
      [0, 1],
      [1, 1],
    ]);
  });

  it("does not count a straight run or a plain diagonal step as doubled", () => {
    expect(findDoubled(draw(["###"]), SHADE)).toEqual([]);
    expect(findDoubled(draw(["#..", ".##", "..."]), SHADE)).toEqual([]);
  });
});

describe("toImage", () => {
  it("maps tones to the palette and clear to transparent", () => {
    const palette = loadPalette();
    const c = createCanvas(2, 1);
    setPixel(c, 0, 0, SAGE);
    const image = toImage(c, palette);
    expect([image.width, image.height]).toEqual([2, 1]);
    expect(Array.from(image.data)).toEqual([0x8e, 0x9a, 0x82, 255, 0, 0, 0, 0]);
  });
});

describe("fromImage", () => {
  const palette = loadPalette();

  it("reads an image in the palette back into tones, with transparency as clear", () => {
    const c = createCanvas(4, 1);
    [INK, SHADE, SAGE, MIST].forEach((tone, x) => setPixel(c, x, 0, tone));
    const back = fromImage(toImage(c, palette), palette);
    expect(show(back)).toEqual(["0123"]);
    const gap = createCanvas(3, 1);
    setPixel(gap, 1, 0, SAGE);
    expect(show(fromImage(toImage(gap, palette), palette))).toEqual([".2."]);
  });

  it("refuses a colour that is not in the palette and a semi-transparent pixel", () => {
    const stray = { width: 1, height: 1, data: Uint8Array.of(1, 2, 3, 255) };
    expect(() => fromImage(stray, palette)).toThrow(/off-palette pixel at 0,0/);
    const half = { width: 1, height: 1, data: Uint8Array.of(...palette[2]!.rgb, 128) };
    expect(() => fromImage(half, palette)).toThrow(/semi-transparent pixel at 0,0/);
  });
});
