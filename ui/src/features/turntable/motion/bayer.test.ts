import { BAYER4 } from "../../../../scripts/art/draw.mjs";
import { BAYER_MATRIX, LINE_MAX_LEVEL, bayerTile, lineTile } from "./bayer";

/** The cells a tile lights, read back from its SVG: "x,y" keys of the 1 x 1 `rect`s of its data URI. */
function lit(uri: string): Set<string> {
  const svg = decodeURIComponent(uri.replace(/^data:image\/svg\+xml,/, ""));
  return new Set([...svg.matchAll(/<rect x='(\d)' y='(\d)' width='1' height='1'\/>/g)].map((m) => `${m[1]},${m[2]}`));
}

describe("bayerTile (R3-3)", () => {
  it("has the matrix of the art generators (BAYER4), entry for entry, so the app need not import the generator", () => {
    expect(BAYER_MATRIX).toEqual(BAYER4);
    expect(BAYER_MATRIX.flat().sort((a, b) => a - b)).toEqual(Array.from({ length: 16 }, (_, k) => k));
  });

  it("is a data URI of an SVG 4 x 4 cells across with crisp edges, so a cell is one art pixel whatever the scale", () => {
    for (const level of [0, 1, 8, 16]) {
      const uri = bayerTile(level);
      expect(uri.startsWith("data:image/svg+xml,")).toBe(true);
      const svg = decodeURIComponent(uri.replace(/^data:image\/svg\+xml,/, ""));
      expect(svg).toContain("viewBox='0 0 4 4'");
      expect(svg).toContain("shape-rendering='crispEdges'");
      expect(svg).toContain("xmlns='http://www.w3.org/2000/svg'");
    }
    // Safe inside a CSS url("..."): no double quote, no raw hash or angle bracket.
    expect(bayerTile(8)).not.toMatch(/["#<>]/);
  });

  it("lights a cell exactly when its entry of the Bayer matrix is below the level, for every level from 0 to 16", () => {
    for (let level = 0; level <= 16; level++) {
      const want = new Set<string>();
      BAYER4.forEach((row: number[], y: number) => row.forEach((entry, x) => entry < level && want.add(`${x},${y}`)));
      expect(lit(bayerTile(level)), `level ${level}`).toEqual(want);
      expect(want.size, `level ${level}`).toBe(level);
    }
  });

  it("is empty at level 0 and full at level 16, and each level adds one cell to the one before", () => {
    expect(lit(bayerTile(0)).size).toBe(0);
    expect(lit(bayerTile(16)).size).toBe(16);
    for (let level = 1; level <= 16; level++) {
      const [before, now] = [lit(bayerTile(level - 1)), lit(bayerTile(level))];
      expect([...before].every((cell) => now.has(cell)), `level ${level}`).toBe(true);
      expect(now.size - before.size).toBe(1);
    }
  });

  it("reads the cell the matrix says at the corners and the middle: level 1 lights (0, 0) alone, level 8 lights x + y even cells of the checkerboard rows", () => {
    expect([...lit(bayerTile(1))]).toEqual(["0,0"]);
    // Level 8 is half of the 16 cells: the prototype's 50 % dither of the load.
    expect(lit(bayerTile(8)).size).toBe(8);
    expect(lit(bayerTile(8)).has("1,1")).toBe(true);
    expect(lit(bayerTile(8)).has("3,3")).toBe(true);
    expect(lit(bayerTile(8)).has("1,0")).toBe(false);
  });

  it("is pure and takes only whole levels from 0 to 16", () => {
    expect(bayerTile(5)).toBe(bayerTile(5));
    for (const bad of [-1, 17, 1.5, Number.NaN]) expect(() => bayerTile(bad), `level ${bad}`).toThrow(RangeError);
  });
});

describe("lineTile (R5-6)", () => {
  /** The rows of the 4 x 8 tile in the order they light: 0, then 4, then 2, then 6. */
  const ORDER = [0, 4, 2, 6] as const;
  /** The first ceil(level / 2) whole rows of `ORDER`, every cell of each. */
  const wanted = (level: number) =>
    new Set(ORDER.slice(0, Math.ceil(level / 2)).flatMap((y) => [0, 1, 2, 3].map((x) => `${x},${y}`)));
  const rowsOf = (level: number) => new Set([...lit(lineTile(level))].map((cell) => Number(cell.split(",")[1])));

  it("has levels 0 to 8 over a 4 x 8 tile", () => {
    expect(LINE_MAX_LEVEL).toBe(8);
  });

  it("is a data URI of an SVG 4 cells across and 8 high with crisp edges, as bayerTile is, and safe inside a CSS url(\"...\")", () => {
    for (const level of [0, 1, 4, 8]) {
      const uri = lineTile(level);
      expect(uri.startsWith("data:image/svg+xml,")).toBe(true);
      const svg = decodeURIComponent(uri.replace(/^data:image\/svg\+xml,/, ""));
      expect(svg).toContain("viewBox='0 0 4 8'");
      expect(svg).toContain("shape-rendering='crispEdges'");
      expect(svg).toContain("xmlns='http://www.w3.org/2000/svg'");
    }
    expect(lineTile(8)).not.toMatch(/["#<>]/);
  });

  it("shows, at level L, the first ceil(L / 2) rows of the order 0, 4, 2, 6, each whole, for every level from 0 to 8", () => {
    for (let level = 0; level <= 8; level++) {
      expect(lit(lineTile(level)), `level ${level}`).toEqual(wanted(level));
    }
    // The spelled-out table of R5-6.
    expect([...rowsOf(0)]).toEqual([]);
    for (const level of [1, 2]) expect([...rowsOf(level)].sort(), `level ${level}`).toEqual([0]);
    for (const level of [3, 4]) expect([...rowsOf(level)].sort(), `level ${level}`).toEqual([0, 4]);
    for (const level of [5, 6]) expect([...rowsOf(level)].sort(), `level ${level}`).toEqual([0, 2, 4]);
    for (const level of [7, 8]) expect([...rowsOf(level)].sort(), `level ${level}`).toEqual([0, 2, 4, 6]);
  });

  it("only ever holds whole lines: every row it lights has all four cells, at every level", () => {
    for (let level = 0; level <= 8; level++) {
      const cells = lit(lineTile(level));
      for (const y of rowsOf(level)) {
        for (const x of [0, 1, 2, 3]) expect(cells.has(`${x},${y}`), `level ${level} cell ${x},${y}`).toBe(true);
      }
      expect(cells.size, `level ${level}`).toBe(4 * rowsOf(level).size);
    }
  });

  it("never lights a cell of an odd row, at any level", () => {
    for (let level = 0; level <= 8; level++) {
      for (const cell of lit(lineTile(level))) expect(Number(cell.split(",")[1]) % 2, `level ${level} cell ${cell}`).toBe(0);
    }
  });

  it("has ceil(level / 2) lines, never fewer than the level before, and level 8 is rows 0, 2, 4 and 6", () => {
    expect(lit(lineTile(0)).size).toBe(0);
    for (let level = 0; level <= 8; level++) expect(rowsOf(level).size, `level ${level}`).toBe(Math.ceil(level / 2));
    for (let level = 1; level <= 8; level++) {
      const [before, now] = [lit(lineTile(level - 1)), lit(lineTile(level))];
      expect([...before].every((cell) => now.has(cell)), `level ${level}`).toBe(true);
      expect(now.size, `level ${level}`).toBeGreaterThanOrEqual(before.size);
    }
    expect(lit(lineTile(8))).toEqual(new Set([0, 2, 4, 6].flatMap((y) => [0, 1, 2, 3].map((x) => `${x},${y}`))));
  });

  it("is pure and takes only whole levels from 0 to 8, and leaves bayerTile as it was", () => {
    expect(lineTile(5)).toBe(lineTile(5));
    for (const bad of [-1, 9, 16, 1.5, Number.NaN]) expect(() => lineTile(bad), `level ${bad}`).toThrow(RangeError);
    // The shelf's dissolve keeps its checker: level 8 of the Bayer tile still lights cells of row 1.
    expect(lit(bayerTile(8)).has("1,1")).toBe(true);
    expect(lit(bayerTile(16)).size).toBe(16);
    expect(decodeURIComponent(bayerTile(8))).toContain("viewBox='0 0 4 4'");
  });
});
