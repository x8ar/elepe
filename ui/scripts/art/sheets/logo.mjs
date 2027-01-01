// Logo sheet: Elepé's logo in small, for the heading of the welcome page. The
// disc is the hand-drawn 24 px master of the app icon, unchanged, and the name
// stands at its right in mist. The name is drawn here, one art pixel for each
// dot of the pixel font and two across for its strokes, because the large one
// of the banner does not reduce by a whole factor.
import { MIST, createCanvas, fromImage, toImage } from "../draw.mjs";
import { readPng } from "../png.mjs";
import { stamp } from "./parts.mjs";

const FRAME = { w: 71, h: 24 };
const DISC = new URL("../../../../design/art/icon/icon-24.png", import.meta.url);

/** "elepé", 42 by 12. */
export const LETTERS = [
  ".........####.........................###.",
  "...........##........................###..",
  "...........##.............................",
  ".#####.....##.....#####...######....#####.",
  "##...##....##....##...##..###..##..##...##",
  "##...##....##....##...##..##...##..##...##",
  "#######....##....#######..##...##..#######",
  "##.........##....##.......##...##..##.....",
  "##...##....##....##...##..###..##..##...##",
  ".#####...######...#####...######....#####.",
  "..........................##..............",
  "..........................##..............",
];

function draw(_layout, palette) {
  const canvas = createCanvas(FRAME.w, FRAME.h);
  const disc = fromImage(readPng(DISC), palette);
  disc.px.forEach((value, i) => {
    canvas.px[Math.floor(i / disc.width) * FRAME.w + (i % disc.width)] = value;
  });
  stamp(canvas, LETTERS, disc.width + 5, 6, MIST);
  return canvas;
}

export default {
  name: "logo",
  count: 1,
  frame: () => ({ ...FRAME }),
  anchor: () => ({ x: 0, y: 0 }),
  draw,
  generate: (layout, palette) => toImage(draw(layout, palette), palette),
};
