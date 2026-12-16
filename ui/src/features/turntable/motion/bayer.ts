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
