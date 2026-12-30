// Small bitmaps for the legends and icons of the sheets, as rows of text:
// `#` is a pixel, `.` is empty. They are drawn with `stamp` (parts.mjs).
// Text on the device is live text; these are only symbols, and the glyphs the
// two pixel fonts are built from (`PLATE_GLYPHS` and `BAR_GLYPHS`, `fonts.mjs`).

/**
 * The glyphs of the plate counter (R2-D4): 0 to 9 on a 3 by 5 grid, a 1 wide
 * colon and a 3 wide slash. This table is the one source of the plate font
 * (`plate-font.mjs`).
 */
export const PLATE_GLYPHS = {
  0: ["###", "#.#", "#.#", "#.#", "###"],
  1: [".#.", "##.", ".#.", ".#.", "###"],
  2: ["###", "..#", "###", "#..", "###"],
  3: ["###", "..#", "###", "..#", "###"],
  4: ["#.#", "#.#", "###", "..#", "..#"],
  5: ["###", "#..", "###", "..#", "###"],
  6: ["###", "#..", "###", "#.#", "###"],
  7: ["###", "..#", "..#", "..#", "..#"],
  8: ["###", "#.#", "###", "#.#", "###"],
  9: ["###", "#.#", "###", "..#", "###"],
  ":": [".", "#", ".", "#", "."],
  "/": ["..#", "..#", ".#.", "#..", "#.."],
};

/**
 * The letters of the words beside the update key: 7 rows over the line and 2
 * under it. This table is the one source of their font (`bar-font.mjs`).
 */
export const BAR_GLYPHS = {
  U: ["#...#", "#...#", "#...#", "#...#", "#...#", "#...#", ".###.", ".....", "....."],
  p: ["....", "....", "###.", "#..#", "#..#", "#..#", "###.", "#...", "#..."],
  d: ["...#", "...#", ".###", "#..#", "#..#", "#..#", ".###", "....", "...."],
  a: ["....", "....", ".##.", "...#", ".###", "#..#", ".###", "....", "...."],
  t: [".#.", ".#.", "###", ".#.", ".#.", ".#.", "..#", "...", "..."],
  e: ["....", "....", ".##.", "#..#", "####", "#...", ".##.", "....", "...."],
  W: ["#...#", "#...#", "#...#", "#.#.#", "#.#.#", "##.##", "#...#", ".....", "....."],
  h: ["#...", "#...", "###.", "#..#", "#..#", "#..#", "#..#", "....", "...."],
  "'": ["#", "#", ".", ".", ".", ".", ".", ".", "."],
  s: ["....", "....", ".###", "#...", ".##.", "...#", "###.", "....", "...."],
  n: ["....", "....", "###.", "#..#", "#..#", "#..#", "#..#", "....", "...."],
  w: [".....", ".....", "#...#", "#...#", "#.#.#", "#.#.#", ".#.#.", ".....", "....."],
  " ": ["..", "..", "..", "..", "..", "..", "..", "..", ".."],
};

/** Start/stop key legends: a tall play triangle and a stop square. */
export const PLAY_WIDE = ["#....", "##...", "###..", "####.", "#####", "####.", "###..", "##...", "#...."];
export const STOP = Array(7).fill("#######");

/** Icons, 7 by 7, except BACK: a left arrow 8 wide by 7 tall, its tail one pixel longer (R2-D10). */
export const PLAY = ["#......", "###....", "#####..", "#######", "#####..", "###....", "#......"];
export const PAUSE = Array(7).fill(".##.##.");
export const BACK = ["...#....", "..##....", ".#######", "########", ".#######", "..##....", "...#...."];
export const HISTORY = [".#####.", "#..#..#", "#..#..#", "#..####", "#.....#", "#.....#", ".#####."];
export const GEAR = ["...#...", ".#.#.#.", "..###..", "###.###", "..###..", ".#.#.#.", "...#..."];

/** Top bar glyphs, 5 by 5. */
export const MINIMIZE = [".....", ".....", "#####", ".....", "....."];
export const CLOSE = ["#...#", ".#.#.", "..#..", ".#.#.", "#...#"];
export const PIN = ["#####", ".#.#.", "#####", "..#..", "..#.."];
export const PIN_SOLID = ["#####", ".###.", "#####", "..#..", "..#.."];
export const GEAR_SMALL = ["#.#.#", ".###.", "##.##", ".###.", "#.#.#"];
/** An arrow down: a new version is ready. */
export const UPDATE = ["..#..", "..#..", "#.#.#", ".###.", "..#.."];
/** An "i": what is new after an update. */
export const NEWS = ["..#..", ".....", ".##..", "..#..", ".###."];

/**
 * The speakers at the two ends of the volume fader, 7 rows tall: a quiet one
 * (a cone, no waves) at the left end and a loud one (the same cone with two
 * close waves) at the right end.
 */
export const SPEAKER_QUIET = ["...#", "..##", "####", "####", "####", "..##", "...#"];
export const SPEAKER_LOUD = [
  "...#...#.",
  "..##....#",
  "####.#..#",
  "####.#..#",
  "####.#..#",
  "..##....#",
  "...#...#.",
];
