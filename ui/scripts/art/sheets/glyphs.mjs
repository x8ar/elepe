// Small bitmaps for the legends and icons of the sheets, as rows of text:
// `#` is a pixel, `.` is empty. They are drawn with `stamp` (parts.mjs).
// Text on the device is live text; these are only symbols and the engraved
// "33 1/3" of the speed plate.

/** The numerals of the speed plate, 3 by 5. */
export const DIGITS = {
  1: [".#.", "##.", ".#.", ".#.", "###"],
  3: ["###", "..#", "###", "..#", "###"],
};

/**
 * The glyphs of the plate counter (R2-D4): 0 to 9 on a 3 by 5 grid, a 1 wide
 * colon and a 3 wide slash. This table is the one source of the plate font
 * (`plate-font.mjs`). `1` and `3` are the numerals of `DIGITS`, spread in until
 * the chassis stops using them.
 */
export const PLATE_GLYPHS = {
  0: ["###", "#.#", "#.#", "#.#", "###"],
  1: DIGITS[1],
  2: ["###", "..#", "###", "#..", "###"],
  3: DIGITS[3],
  4: ["#.#", "#.#", "###", "..#", "..#"],
  5: ["###", "#..", "###", "..#", "###"],
  6: ["###", "#..", "###", "#.#", "###"],
  7: ["###", "..#", "..#", "..#", "..#"],
  8: ["###", "#.#", "###", "#.#", "###"],
  9: ["###", "#.#", "###", "..#", "###"],
  ":": [".", "#", ".", "#", "."],
  "/": ["..#", "..#", ".#.", "#..", "#.."],
};

/** The slash of "1/3" on the speed plate: a true 45 degree diagonal, one pixel a row (G3 P3 retouch of the 3 by 5 slash that had stubs). */
export const SLASH = ["....#", "...#.", "..#..", ".#...", "#...."];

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
