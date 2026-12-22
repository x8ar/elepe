// @vitest-environment node
import layout from "../../../../../design/art/layout.json";
import { DIM_TOP, dimMask, dimMaskHalf, inBayHole, inPlatterHole, sleeveMaskHalf, sleeveMaskHeld, sleeveMaskWhole } from "./dimMask";

const { display } = layout.layers;
const { width: W, height: H } = layout.size;

/** The mask's SVG, decoded from the data URI. */
const svgOf = (uri: string) => decodeURIComponent(uri.replace(/^data:image\/svg\+xml,/, ""));

/** The art pixels the mask's rects light, in art rows (the box's row 0 is art row `DIM_TOP`). */
function lit(uri: string): Set<string> {
  const pixels = new Set<string>();
  for (const [, attributes] of svgOf(uri).matchAll(/<rect\b([^>]*)\/>/g)) {
    const read = (name: string) => Number(attributes!.match(new RegExp(`\\b${name}='(\\d+)'`))?.[1]);
    const [x, y, w, h] = [read("x"), read("y"), read("width"), read("height")];
    for (let dy = 0; dy < h; dy++) for (let dx = 0; dx < w; dx++) pixels.add(`${x + dx},${y + dy + DIM_TOP}`);
  }
  return pixels;
}

const onDisplay = (x: number, y: number) =>
  x >= display.x && x < display.x + display.w && y >= display.y && y < display.y + display.h;

/** Row 296 crosses the rounded corners: it ends inside their ink, which is on columns 1 and 198. */
const onCorner = (x: number, y: number) => y === 296 && (x < 2 || x > 197);

/** Each mask, its rows, and what it leaves clear inside columns 1 to 198. */
const MASKS = [
  {
    name: "half",
    mask: sleeveMaskHalf,
    row: (y: number) => y % 4 === 0 && y >= 20 && y <= 296,
    hole: (x: number, y: number) => inPlatterHole(x, y) || onDisplay(x, y),
  },
  {
    name: "whole",
    mask: sleeveMaskWhole,
    row: (y: number) => y % 2 === 0 && y >= 18 && y <= 296,
    hole: (x: number, y: number) => inPlatterHole(x, y) || onDisplay(x, y),
  },
  {
    name: "held",
    mask: sleeveMaskHeld,
    row: (y: number) => y % 2 === 0 && y >= 18 && y <= 296,
    hole: (x: number, y: number) => inPlatterHole(x, y) || onDisplay(x, y) || inBayHole(x, y),
  },
];

describe("the lines behind the sleeve back", () => {
  it("the display hole is layers.display: columns 10 to 189, rows 20 to 59", () => {
    expect(display).toEqual({ x: 10, y: 20, w: 180, h: 40 });
  });

  it.each(MASKS)("$name: every pixel is lit on its rows, on columns 1 to 198, outside its holes and the corners, and nowhere else", ({ mask, row, hole }) => {
    const pixels = lit(mask());
    let lines = 0;
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const want = row(y) && x >= 1 && x <= 198 && !onCorner(x, y) && !hole(x, y);
        if (want) lines += 1;
        expect(pixels.has(`${x},${y}`), `${x},${y}`).toBe(want);
      }
    }
    expect(lines).toBeGreaterThan(0);
    expect(pixels.size).toBe(lines);
  });

  it.each(MASKS)("$name: no run on rows 16, 17 or below 296, or on columns 0 and 199, and the last row keeps the ink of the corners", ({ mask }) => {
    const rects = [...svgOf(mask()).matchAll(/<rect x='(\d+)' y='(\d+)' width='(\d+)' height='1'\/>/g)].map(
      ([, x, y, w]) => ({ x: Number(x), y: Number(y) + DIM_TOP, w: Number(w) }),
    );
    expect(rects.length).toBeGreaterThan(0);
    for (const { x, y, w } of rects) {
      expect(y, `row ${y}`).toBeGreaterThanOrEqual(18);
      expect(y, `row ${y}`).toBeLessThanOrEqual(296);
      expect(x, `row ${y}`).toBeGreaterThanOrEqual(1);
      expect(x + w, `row ${y}`).toBeLessThanOrEqual(199);
    }
    expect(rects.filter(({ y }) => y === 296)).toEqual([{ x: 2, y: 296, w: 196 }]);
  });

  it("the bay and the side counter are lined, and only the held mask clears the bay", () => {
    const { speedPlate } = layout.layers;
    for (const mask of [sleeveMaskWhole, sleeveMaskHeld]) expect(lit(mask()).has(`${speedPlate.x + 5},${speedPlate.y + 2}`)).toBe(true);
    expect(lit(sleeveMaskWhole()).has("145,206")).toBe(true);
    expect(lit(sleeveMaskHeld()).has("145,206")).toBe(false);
  });

  it.each([
    ["half", sleeveMaskHalf],
    ["whole", sleeveMaskWhole],
  ])("%s: every pixel is on a row the trip's own dim lines, so the hand-over never moves a line", (_, mask) => {
    const trip = new Set([...lit(dimMask())].map((pixel) => Number(pixel.split(",")[1])));
    for (const pixel of lit(mask())) expect(trip.has(Number(pixel.split(",")[1])), pixel).toBe(true);
    const half = new Set([...lit(dimMaskHalf())].map((pixel) => Number(pixel.split(",")[1])));
    for (const pixel of lit(sleeveMaskHalf())) expect(half.has(Number(pixel.split(",")[1])), pixel).toBe(true);
  });

  it("is built as the trip's masks are: the same viewBox and crisp edges, and a safe, stable data URI of its own", () => {
    const header = (svg: string) => svg.match(/^<svg[^>]*>/)?.[0];
    for (const { mask } of MASKS) {
      const uri = mask();
      expect(header(svgOf(uri))).toBe(header(svgOf(dimMask())));
      expect(uri.startsWith("data:image/svg+xml,")).toBe(true);
      expect(uri).not.toMatch(/["#<>']/);
      expect(mask()).toBe(uri);
    }
    expect(new Set(MASKS.map(({ mask }) => mask())).size).toBe(3);
  });
});
