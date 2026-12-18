/**
 * The Bayer 4 x 4 threshold matrix: a cell is lit when its entry is below the level. It is the generators' own
 * (`BAYER4` of `scripts/art/draw.mjs`); the app does not import the generator, and a test compares the two.
 */
export const BAYER_MATRIX: readonly (readonly number[])[] = [
  [0, 8, 2, 10],
  [12, 4, 14, 6],
  [3, 11, 1, 9],
  [15, 7, 13, 5],
];

/** The side of the tile, in art pixels: one cell of the matrix is one art pixel. */
export const TILE = 4;

/** The most cells a level can light: the matrix has 16 entries, 0 to 15, and a cell is lit when its entry is below the level. */
export const MAX_LEVEL = 16;

/**
 * The 4 x 4 Bayer tile of one dither level as an SVG data URI (R3-3), for the mask of the trip's dither and of the
 * panel's dissolve: a cell is lit when its entry of the matrix (`BAYER_MATRIX`) is
 * below the level, so level 0 lights none and level 16 all, and every level lights one cell more than the one before.
 * It is `TILE` art pixels wide: the style sheet sizes it to `TILE` x --px and anchors it on art pixel (0, 0), so a cell is
 * one whole art pixel at every scale and never smoothed. The URI has no quote, hash or bracket, so it sits inside a CSS
 * `url("...")`.
 */
export function bayerTile(level: number): string {
  if (!Number.isInteger(level) || level < 0 || level > MAX_LEVEL) {
    throw new RangeError(`a dither level is a whole number from 0 to ${MAX_LEVEL}, not ${level}`);
  }
  const cells = BAYER_MATRIX.flatMap((row, y) =>
    row.flatMap((entry, x) => (entry < level ? [`<rect x='${x}' y='${y}' width='1' height='1'/>`] : [])),
  );
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 ${TILE} ${TILE}' shape-rendering='crispEdges'>${cells.join("")}</svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg).replaceAll("'", "%27")}`;
}

/** The height of the line tile, in art pixels: eight rows, so the dim's lines sit on every other row at its fullest. */
export const LINE_TILE_HEIGHT = 8;

/**
 * The rows of the 4 x 8 line tile in the order they light (R5-6): row 0, then row 4, then rows 2 and 6, so a single line
 * is one in eight rows, two lines one in four, and four lines one in two. Only even rows are ever lit.
 */
const LINE_ROWS: readonly number[] = [0, 4, 2, 6];

/** The most the dim can show: four whole lines (rows 0, 2, 4 and 6), reached at level 7 and held at level 8. */
export const LINE_MAX_LEVEL = 2 * LINE_ROWS.length;

/**
 * The 4 x 8 line tile of one dim level as an SVG data URI (R5-6), for the mask of the trip's dim: it only ever holds
 * whole lines. Level L shows the first ceil(L / 2) rows of `LINE_ROWS`, each a full row of `TILE` cells, so level 0 shows
 * none, levels 1 and 2 the line on row 0, 3 and 4 rows 0 and 4, 5 and 6 rows 0, 4 and 2, and 7 and 8 rows 0, 2, 4 and 6;
 * a level never shows part of a line and a higher level never shows fewer lines. It is `TILE` art pixels wide and
 * `LINE_TILE_HEIGHT` tall: the style sheet sizes it to 4 x 8 x --px and anchors it on art pixel (0, 0), with the same URI
 * style as `bayerTile`, so it sits inside a CSS `url("...")`. The shelf panel's dissolve keeps `bayerTile`.
 */
export function lineTile(level: number): string {
  if (!Number.isInteger(level) || level < 0 || level > LINE_MAX_LEVEL) {
    throw new RangeError(`a dim level is a whole number from 0 to ${LINE_MAX_LEVEL}, not ${level}`);
  }
  const cells = LINE_ROWS.slice(0, Math.ceil(level / 2)).flatMap((y) =>
    Array.from({ length: TILE }, (_, x) => `<rect x='${x}' y='${y}' width='1' height='1'/>`),
  );
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 ${TILE} ${LINE_TILE_HEIGHT}' shape-rendering='crispEdges'>${cells.join("")}</svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg).replaceAll("'", "%27")}`;
}
