// @vitest-environment node
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import layout from "../../../../../design/art/layout.json";
import { readPng } from "../../../../scripts/art/png.mjs";
import { lineTile } from "../motion/bayer";

const read = (name: string) =>
  readFileSync(fileURLToPath(new URL(name, import.meta.url)), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const css = read("./tripOverlay.css");

/** The body of the rule with exactly this selector. */
const rule = (selector: string): string =>
  css.match(new RegExp(`(?:^|\\})\\s*${selector.replace(/[.[\]()="*^$+]/g, "\\$&")}\\s*\\{([^}]*)\\}`))?.[1] ?? "";

/** The z-indexes the rest of the device uses, from its own style sheets. */
const zIndexes = (name: string): number[] =>
  [...read(name).matchAll(/z-index:\s*(\d+)/g)].map((match) => Number(match[1]));

const { topBar } = layout.layers;
/** The first row under the title bar. */
const BODY_TOP = topBar.y + topBar.h;

/** The prototype's 4 x 4 Bayer matrix (`load-proto.py`), indexed [y % 4][x % 4]. */
const BAYER = [
  [0, 8, 2, 10],
  [12, 4, 14, 6],
  [3, 11, 1, 9],
  [15, 7, 13, 5],
];

/** The 4 x 4 line tile of a level, decoded from its data URI: the set of "x,y" art pixels that are lit (drawn in `shade`). */
function tile(level: number): Set<string> {
  const svg = decodeURIComponent(lineTile(level).replace(/^data:image\/svg\+xml,/, ""));
  const ink = new Set<string>();
  for (const [, attributes] of svg.matchAll(/<rect\b([^>]*)\/>/g)) {
    const read = (name: string, otherwise: number) => Number(attributes!.match(new RegExp(`\\b${name}='(\\d+)'`))?.[1] ?? otherwise);
    const [x, y, w, h] = [read("x", 0), read("y", 0), read("width", 0), read("height", 0)];
    for (let dy = 0; dy < h; dy++) for (let dx = 0; dx < w; dx++) ink.add(`${x + dx},${y + dy}`);
  }
  return ink;
}

/** A length of the form `calc(N * var(--px, 1px))`, or a bare 0, in art pixels. */
function art(length: string): number {
  if (length === "0") return 0;
  const match = length.match(/^calc\((-?\d+) \* var\(--px, 1px\)\)$/);
  if (match === null) throw new Error(`not a whole number of art pixels: ${length}`);
  return Number(match[1]);
}

describe("the trip overlay's style sheet (R2-D2, 5.69j)", () => {
  it("(c) the dither covers only the device body below the top bar: its box starts at the row under the title bar", () => {
    const dither = rule(".trip__dither");
    expect(BODY_TOP).toBe(16);
    expect(dither).toMatch(/top:\s*calc\(var\(--dither-top\) \* var\(--px, 1px\)\)/);
    expect(dither).not.toMatch(/(^|[;\s])top:\s*0/);
    // Nothing of the overlay is placed on the title bar's rows: the other boxes are the overlay's own, which draws nothing,
    // and the cover's, which is placed by the tick's own y and never reaches the bar.
    expect(css.match(/\btop:/g)).toHaveLength(3);
    expect(rule(".trip__cover")).toMatch(/top:\s*calc\(var\(--y\)/);
    expect(rule(".trip")).toMatch(/top:\s*0/);
  });

  it("(R5-5) every level 1 to 8 is shade lines on every other art row: the tile of the level, decoded, lights the cells of rows 0 and 2 whose Bayer rank is below the level, over an 8 x 8 art-pixel window anchored on (0, 0)", () => {
    // The eight cells of rows 0 and 2 ranked by their Bayer entries: 0, 1, 2, 3, 8, 9, 10, 11.
    const ranked = [0, 2]
      .flatMap((y) => BAYER[y]!.map((entry, x) => ({ entry, x, y })))
      .sort((a, b) => a.entry - b.entry);
    expect(ranked.map((cell) => cell.entry)).toEqual([0, 1, 2, 3, 8, 9, 10, 11]);
    for (let level = 1; level <= 8; level++) {
      const lit = tile(level);
      expect(lit.size, `level ${level}`).toBe(level);
      for (let y = 0; y < 8; y++) {
        for (let x = 0; x < 8; x++) {
          const want = ranked.findIndex((cell) => cell.x === x % 4 && cell.y === y % 4);
          expect(lit.has(`${x % 4},${y % 4}`), `level ${level} at ${x},${y}`).toBe(want !== -1 && want < level);
        }
      }
    }
    // Level 8 is both lines whole, and the odd rows are clear.
    expect(tile(8)).toEqual(new Set([0, 1, 2, 3].flatMap((x) => [`${x},0`, `${x},2`])));
  });

  it("(R3-3) draws no 2 x 2 tile and holds no tile of its own: the mask image is the tick's --tile, and no opacity or filter is anywhere in the overlay's styles", () => {
    expect(css).not.toMatch(/viewBox='0 0 2 2'|data:image\/svg/);
    expect(rule(".trip[data-dim] .trip__dither")).toMatch(/mask-image:\s*var\(--tile\)/);
    expect(rule(".trip[data-dim] .trip__dither")).toMatch(/display:\s*block/);
    expect(css).not.toMatch(/opacity|filter/);
    expect(css).not.toMatch(/data-dim="\d+"/);
  });

  it("(R5-5) the pattern is shade in whole art pixels, opaque or clear: no opacity, no filter, no blur and no gradient smoothing in the overlay's styles", () => {
    expect(css).not.toMatch(/opacity|filter|blur|gradient|backdrop|mix-blend|rgba?\(|hsla?\(|oklch|oklab|#[0-9a-f]{3,8}\b/i);
    expect(rule(".trip__dither")).toMatch(/background-color:\s*var\(--elepe-color-shade\)/);
    // The dither's lines are shade (R5-5, no longer ink); the cover's border is ink and the face of a cover that has no image is shade.
    const tokens = [...css.matchAll(/var\(--elepe-color-([a-z-]+)\)/g)].map((match) => match[1]);
    expect(new Set(tokens)).toEqual(new Set(["ink", "shade"]));
    expect(rule(".trip__dither")).not.toMatch(/ink/);
    // The mask is an image with no colour of its own: the rects are opaque and everything else is clear.
    expect(rule(".trip[data-dim] .trip__dither")).not.toMatch(/fill|opacity|stop/);
    expect(rule(".trip__dither")).toMatch(/image-rendering:\s*pixelated/);
  });

  it("(R3-3) a tile pixel is --px device pixels wide at every scale from 1x to 4x, and the tile is four of them: whole art pixels at 2x, 3x and 4x", () => {
    const size = rule(".trip__dither").match(/mask-size:\s*([^;]+);/)?.[1] ?? "";
    expect(size).toBe("calc(4 * var(--px, 1px)) calc(4 * var(--px, 1px))");
    const svg = decodeURIComponent(lineTile(8).replace(/^data:image\/svg\+xml,/, ""));
    // The image is 4 units wide and high and the unit is a tile pixel: the whole tile is 4 art pixels at every scale.
    expect(svg).toMatch(/viewBox='0 0 4 4'/);
    for (const px of [1, 2, 3, 4]) {
      const [w, h] = size.split(" calc").map((part) => Number(part.match(/(\d+) \*/)?.[1]) * px);
      expect([w, h]).toEqual([4 * px, 4 * px]);
      expect((w! / 4) % 1).toBe(0);
    }
    expect(svg).toMatch(/shape-rendering='crispEdges'/);
    expect(rule(".trip__dither")).toMatch(/mask-repeat:\s*repeat/);
    // The box starts on a multiple of the tile, so the matrix's rows line up with the art rows.
    expect(BODY_TOP % 4).toBe(0);
  });

  it("anchors the pattern on art pixel (0, 0), not on the box: the mask starts as far above the box as the box is below the top", () => {
    const dither = rule(".trip__dither");
    expect(dither).toMatch(/left:\s*0/);
    expect(dither).toMatch(/mask-position:\s*0 calc\(var\(--dither-top\) \* var\(--px, 1px\) \* -1\)/);
  });

  it("level 0 draws nothing: the dither is not displayed unless the root carries a level", () => {
    expect(rule(".trip__dither")).toMatch(/display:\s*none/);
    expect(rule(".trip[data-dim] .trip__dither")).toMatch(/display:\s*block/);
    expect(css).not.toMatch(/data-dim="0"/);
  });

  it("is above the keys, the display, the fader and the plate: its z-index is greater than every control's, and it takes no pointer event", () => {
    const z = Number(rule(".trip").match(/z-index:\s*(\d+)/)?.[1]);
    const controls = [...zIndexes("../turntable.css"), ...zIndexes("./scene.css"), ...zIndexes("../../../components/atoms.css"), ...zIndexes("../../../components/marquee.css"), ...zIndexes("../../window/topBar.css")];
    expect(Math.max(...controls)).toBe(2);
    expect(z).toBeGreaterThan(Math.max(...controls));
    expect(rule(".trip")).toMatch(/pointer-events:\s*none/);
    expect(rule(".trip")).toMatch(/position:\s*absolute/);
    expect(rule(".trip")).toMatch(/width:\s*calc\(var\(--art-w\) \* var\(--px, 1px\)\)/);
    expect(rule(".trip")).toMatch(/height:\s*calc\(var\(--art-h\) \* var\(--px, 1px\)\)/);
  });

  it("(b) stops at the chassis' opaque pixels: no dithered pixel lies on a clear corner of the chassis, and every opaque pixel below the top bar can be dithered", () => {
    const polygon = rule(".trip__dither").match(/clip-path:\s*polygon\(([^;]*)\);/)?.[1] ?? "";
    const points = polygon.split(/,\s*(?=(?:calc|0))/).map((point) => {
      const [x, y] = point.trim().split(/\s+(?=calc|0)/);
      return [art(x!), art(y!)] as const;
    });
    expect(points.length).toBeGreaterThanOrEqual(4);

    /** Even-odd test of the middle of a pixel, in the box's own rows (the top of the box is `BODY_TOP`). */
    const inside = (px: number, py: number) => {
      let on = false;
      for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
        const [xi, yi] = points[i]!;
        const [xj, yj] = points[j]!;
        if (yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) on = !on;
      }
      return on;
    };
    const chassis = readPng(fileURLToPath(new URL("../../../assets/sprites/chassis.png", import.meta.url)));
    let clear = 0;
    for (let y = BODY_TOP; y < chassis.height; y++) {
      for (let x = 0; x < chassis.width; x++) {
        const opaque = chassis.data[(y * chassis.width + x) * 4 + 3] !== 0;
        if (!opaque) clear += 1;
        expect(inside(x + 0.5, y - BODY_TOP + 0.5), `${x},${y}`).toBe(opaque);
      }
    }
    // The four rounded corners of the chassis: ten clear pixels each, the two at the top lie in the title bar.
    expect(clear).toBe(20);
  });

  it("(b) draws the cover at its real resolution, crisp, never pixelated or recoloured: an img with object-fit: cover as the bay's own, no canvas, no transform scale and no background image", () => {
    const image = rule(".trip__cover img");
    expect(image).toMatch(/object-fit:\s*cover/);
    expect(image).toMatch(/width:\s*100%/);
    expect(image).toMatch(/height:\s*100%/);
    expect(image).toMatch(/display:\s*block/);
    expect(css).not.toMatch(/canvas|transform|scale\(|background-image|background:\s*url/);
    // Only the dither is pixelated, and it is a mask, not a picture: the cover has no rendering rule of its own.
    expect(css.match(/image-rendering/g)).toHaveLength(1);
    expect(image).not.toMatch(/image-rendering/);
  });

  it("(c) the cover sits at the tick's box in whole art pixels, above the dither, with a 1 px ink border outside it, and an album with no image has the shade face", () => {
    const cover = rule(".trip__cover");
    expect(cover).toMatch(/position:\s*absolute/);
    expect(cover).toMatch(/left:\s*calc\(var\(--x\) \* var\(--px, 1px\)\)/);
    expect(cover).toMatch(/top:\s*calc\(var\(--y\) \* var\(--px, 1px\)\)/);
    expect(cover).toMatch(/width:\s*calc\(var\(--w\) \* var\(--px, 1px\)\)/);
    expect(cover).toMatch(/height:\s*calc\(var\(--h\) \* var\(--px, 1px\)\)/);
    // The border is drawn outside the box and never changes it: a hard shadow of one art pixel on every side.
    // (R3-3) only while the cover carries its ring (`data-cover-ring`): the bay's cover at rest has none.
    expect(cover).not.toMatch(/box-shadow/);
    expect(rule(".trip[data-cover-ring] .trip__cover")).toMatch(/box-shadow:\s*0 0 0 var\(--px, 1px\) var\(--elepe-color-ink\)/);
    expect(cover).toMatch(/background-color:\s*var\(--elepe-color-shade\)/);
    expect(cover).toMatch(/display:\s*none/);
    expect(rule(".trip[data-cover] .trip__cover")).toMatch(/display:\s*block/);
    // After the dither in the document, so above it.
    expect(css.indexOf(".trip__dither")).toBeLessThan(css.indexOf(".trip__cover"));
  });

  it("the disc group draws only while a disc is in flight, the sprites of its size or the record's own, and nothing else of it", () => {
    expect(rule(".trip__disc")).toMatch(/position:\s*absolute/);
    expect(rule(".trip__disc")).toMatch(/inset:\s*0/);
    expect(rule(".trip:not([data-disc]) .trip__disc")).toMatch(/display:\s*none/);
    // The six record-size discs are the ones of every size but the record's 125, which is the `record` sprite.
    expect(rule('.trip[data-disc="125"] .trip__sized')).toMatch(/display:\s*none/);
    expect(rule('.trip:not([data-disc="125"]) .trip__seated')).toMatch(/display:\s*none/);
    expect(css).not.toMatch(/data-disc="(?!125")/);
  });

  it("(c) the disc is behind the cover while it comes out and above it from the first grow tick: the group lifts over the cover only with the mark, and the cover has no z-index of its own", () => {
    expect(rule(".trip[data-disc-above] .trip__disc")).toMatch(/z-index:\s*1\s*;?\s*$/);
    expect(rule(".trip__disc")).not.toMatch(/z-index/);
    expect(rule(".trip__cover")).not.toMatch(/z-index/);
    expect(rule(".trip__dither")).not.toMatch(/z-index/);
    // Inside the overlay's own stacking context, so it is above every control of the device as the cover is, and above the panel stage (3).
    expect(rule(".trip")).toMatch(/z-index:\s*4/);
    expect(css.indexOf(".trip__dither")).toBeLessThan(css.indexOf(".trip__disc"));
  });

  it("(R3-3) the sheen is the record's own and shows only at 125, and the overlay's crisp spindle shows only while the 125 disc is on its seat, never dithered or masked", () => {
    expect(rule(".trip:not([data-disc-seat]) .trip__spindle")).toMatch(/display:\s*none/);
    expect(rule(".trip__spindle")).not.toMatch(/mask|opacity|filter|transform/);
    expect(css).not.toMatch(/data-disc-seat="/);
    // The sheen is a `trip__seated` layer, so it is hidden with the rest of the 125 art at every other size.
    expect(rule(".trip:not([data-disc=\"125\"]) .trip__seated")).toMatch(/display:\s*none/);
  });

  it("(R4-7) the label of the record that leaves shows while the overlay is outgoing and the new record's after it", () => {
    expect(rule(".trip:not([data-outgoing]) .center-label--out")).toMatch(/display:\s*none/);
    expect(rule(".trip[data-outgoing] .center-label--out + .center-label")).toMatch(/display:\s*none/);
  });

  it("(R3-1) the rings of the side that leaves show while the overlay is outgoing and the new side's after it, and a ring with no room is off", () => {
    expect(rule(".trip[data-outgoing] .trip__rings-in")).toMatch(/display:\s*none/);
    expect(rule(".trip:not([data-outgoing]) .trip__rings-out")).toMatch(/display:\s*none/);
    expect(rule(".trip__ring[data-off]")).toMatch(/display:\s*none/);
    // They are scaled by nothing and have no rule of their own that moves, fades or smooths them.
    expect(css).not.toMatch(/\.trip__ring[^{]*\{[^}]*(transform|scale|opacity|filter|transition)/);
  });
});
