// Small bitmaps for the legends and icons of the sheets, as rows of text:
// `#` is a pixel, `.` is empty. They are drawn with `stamp` (parts.mjs).
// Text on the device is live text; these are only symbols and the numerals on
// the 33 and 45 keys.

/** The numerals of the speed keys, 3 by 5. */
export const DIGITS = {
  3: ["###", "..#", "###", "..#", "###"],
  4: ["#.#", "#.#", "###", "..#", "..#"],
  5: ["###", "#..", "###", "..#", "###"],
};

/** Start/stop key legends: a tall play triangle and a stop square. */
export const PLAY_WIDE = ["#....", "##...", "###..", "####.", "#####", "####.", "###..", "##...", "#...."];
export const STOP = Array(7).fill("#######");

/** Icons, 7 by 7. */
export const PLAY = ["#......", "###....", "#####..", "#######", "#####..", "###....", "#......"];
export const PAUSE = Array(7).fill(".##.##.");
export const BACK = ["...#...", "..##...", ".######", "#######", ".######", "..##...", "...#..."];
export const HISTORY = [".#####.", "#..#..#", "#..#..#", "#..####", "#.....#", "#.....#", ".#####."];
export const GEAR = ["...#...", ".#.#.#.", "..###..", "###.###", "..###..", ".#.#.#.", "...#..."];

/** Top bar glyphs, 5 by 5. */
export const MINIMIZE = [".....", ".....", ".....", ".....", "#####"];
export const CLOSE = ["#...#", ".#.#.", "..#..", ".#.#.", "#...#"];
export const PIN = ["#####", ".#.#.", "#####", "..#..", "..#.."];
export const PIN_SOLID = ["#####", ".###.", "#####", "..#..", "..#.."];
export const GEAR_SMALL = ["#.#.#", ".###.", "##.##", ".###.", "#.#.#"];
