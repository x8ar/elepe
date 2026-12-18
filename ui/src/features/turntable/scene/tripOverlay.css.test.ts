// @vitest-environment node
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import layout from "../../../../../design/art/layout.json";
import { readPng } from "../../../../scripts/art/png.mjs";
import { DIM_TOP, dimMask } from "./dimMask";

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

/** The body of the rule for the interlaced levels, 1 and 2 (R5-8). */
const interlaced =
  css.match(/\.trip\[data-dim="1"\] \.trip__dither,\s*\.trip\[data-dim="2"\] \.trip__dither\s*\{([^}]*)\}/)?.[1] ?? "";

/** The body of the rule for a drawn panel under the dim, any level (R5-9), and for the interlaced levels over it. */
const overPanel = css.match(/\.trip\[data-panel\]\[data-dim\] \.trip__dither\s*\{([^}]*)\}/)?.[1] ?? "";
const overPanelInterlaced =
  css.match(
    /\.trip\[data-panel\]\[data-dim="1"\] \.trip__dither,\s*\.trip\[data-panel\]\[data-dim="2"\] \.trip__dither\s*\{([^}]*)\}/,
  )?.[1] ?? "";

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

  it("(R5-7, R5-8) the dim is the full mask on every level above 0 but the interlaced ones: the active rule masks with the overlay's --dim-mask, and only levels 1 and 2 pick another", () => {
    const active = rule(".trip[data-dim] .trip__dither");
    expect(active).toMatch(/mask-image:\s*var\(--dim-mask\)/);
    expect(active).toMatch(/display:\s*block/);
    expect(css).not.toMatch(/--tile|data-dim~=|data-dim[<>^$*]/);
    // The only selectors that name a level are 1 and 2, in two rules (R5-9 adds the one over a drawn panel) that set a half mask and nothing else.
    expect([...css.matchAll(/data-dim="(\d+)"/g)].map((match) => match[1])).toEqual(["1", "2", "1", "2"]);
    expect(interlaced).toMatch(/^\s*mask-image:\s*var\(--dim-mask-half\);\s*$/);
    // It comes after the rule it overrides, with the same specificity or more, so levels 1 and 2 win over it.
    expect(css.indexOf('data-dim="1"')).toBeGreaterThan(css.indexOf(".trip[data-dim] .trip__dither"));
  });

  it("(R5-8) levels 1 and 2 draw the half mask and nothing else is chosen by level: the rule is for exactly those two levels, on the same dither, and the half mask is the overlay's own variable", () => {
    expect(css).toMatch(/\.trip\[data-dim="1"\] \.trip__dither,\s*\.trip\[data-dim="2"\] \.trip__dither\s*\{/);
    expect(interlaced).not.toMatch(/display|mask-size|mask-repeat|mask-position|background|clip-path/);
    // The size, the position and the box are the active rule's, so the half picture is stretched over the same box.
    expect(css).not.toMatch(/data-dim="(?!1"|2")/);
    expect(css.match(/--dim-mask-half/g)).toHaveLength(1);
  });

  it("(R5-9) over a drawn panel (the overlay's data-panel, from the tick's shelf level) the dim uses the hole-free masks: the whole one on any level, the whole half one on levels 1 and 2, after and no weaker than the rules they override, and without :has", () => {
    expect(overPanel).toMatch(/^\s*mask-image:\s*var\(--dim-mask-whole\);\s*$/);
    expect(overPanelInterlaced).toMatch(/^\s*mask-image:\s*var\(--dim-mask-whole-half\);\s*$/);
    expect(css).not.toMatch(/:has\(|:is\(|:where\(/);
    // Order decides between rules of one specificity: the active rule, then the interlaced one, then over the panel, then the interlaced one over it.
    const order = [
      ".trip[data-dim] .trip__dither",
      '.trip[data-dim="1"] .trip__dither',
      ".trip[data-panel][data-dim] .trip__dither",
      '.trip[data-panel][data-dim="1"] .trip__dither',
    ].map((selector) => css.indexOf(selector));
    expect(order.every((at) => at >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    // The panel's rules need a level too, so with no dim nothing is drawn, and they set the mask image only.
    expect(overPanel).not.toMatch(/display|mask-size|mask-repeat|mask-position|background|clip-path/);
    expect(overPanelInterlaced).not.toMatch(/display|mask-size|mask-repeat|mask-position|background|clip-path/);
    expect(css.match(/--dim-mask-whole-half/g)).toHaveLength(1);
    expect(css.match(/--dim-mask-whole\b(?!-half)/g)).toHaveLength(1);
  });

  it("(R3-3) draws no 2 x 2 tile and holds no tile of its own: the mask image is the overlay's one --dim-mask, and no opacity or filter is anywhere in the overlay's styles", () => {
    expect(css).not.toMatch(/viewBox='0 0 2 2'|data:image\/svg/);
    expect(rule(".trip[data-dim] .trip__dither")).toMatch(/display:\s*block/);
    expect(css).not.toMatch(/opacity|filter/);
    expect(css).not.toMatch(/data-dim="(?!1"|2")\d+"/);
  });

  it("(R5-5) the pattern is shade in whole art pixels, opaque or clear: no opacity, no filter, no blur and no gradient smoothing in the overlay's styles", () => {
    expect(css).not.toMatch(/opacity|filter|blur|gradient|backdrop|mix-blend|rgba?\(|hsla?\(|oklch|oklab|#[0-9a-f]{3,8}\b/i);
    expect(rule(".trip__dither")).toMatch(/background-color:\s*var\(--elepe-color-shade\)/);
    // The dither's lines are shade (R5-5, no longer ink), so is the face of a cover that has no image and so are the flight shadows (R5-9); the only ink is the cover's border (R5-9).
    const tokens = [...css.matchAll(/var\(--elepe-color-([a-z-]+)\)/g)].map((match) => match[1]);
    expect(new Set(tokens)).toEqual(new Set(["shade", "ink"]));
    expect(rule(".trip__dither")).not.toMatch(/ink/);
    // The mask is an image with no colour of its own: the rects are opaque and everything else is clear.
    expect(rule(".trip[data-dim] .trip__dither")).not.toMatch(/fill|opacity|stop/);
    expect(rule(".trip__dither")).toMatch(/image-rendering:\s*pixelated/);
  });

  it("(R5-7) the mask is stretched over the dim's box and nothing else: one 200 x 284 picture on a box of 200 x 284 art pixels, so a mask pixel is --px device pixels at every scale from 1x to 4x, whole art pixels and never smoothed", () => {
    const dither = rule(".trip__dither");
    const active = rule(".trip[data-dim] .trip__dither");
    expect(active).toMatch(/mask-size:\s*100% 100%/);
    expect(active).toMatch(/mask-repeat:\s*no-repeat/);
    expect(active).toMatch(/mask-position:\s*0 0\s*;/);
    expect(dither).not.toMatch(/mask-repeat|mask-size|mask-position/);
    expect(dither).toMatch(/image-rendering:\s*pixelated/);
    // The box is the whole art width and the rows from the title bar down: the picture's viewBox is exactly that box.
    expect(dither).toMatch(/left:\s*0/);
    expect(dither).toMatch(/width:\s*100%/);
    expect(dither).toMatch(/bottom:\s*0/);
    const box = [layout.size.width, layout.size.height - BODY_TOP];
    expect(box).toEqual([200, 284]);
    const svg = decodeURIComponent(dimMask().replace(/^data:image\/svg\+xml,/, ""));
    expect(svg).toContain(`viewBox='0 0 ${box[0]} ${box[1]}'`);
    for (const px of [1, 2, 3, 4]) expect([box[0]! * px, box[1]! * px].every(Number.isInteger)).toBe(true);
    expect(svg).toMatch(/shape-rendering='crispEdges'/);
    expect(DIM_TOP).toBe(BODY_TOP);
  });

  it("(R5-7) anchors the picture on art pixel (0, 0) of the device: the box is at x 0 and at the row under the title bar, and the picture starts on the box's corner, so its even rows are the device's even art rows", () => {
    const dither = rule(".trip__dither");
    expect(dither).toMatch(/left:\s*0/);
    expect(dither).toMatch(/top:\s*calc\(var\(--dither-top\) \* var\(--px, 1px\)\)/);
    expect(rule(".trip[data-dim] .trip__dither")).toMatch(/mask-position:\s*0 0\s*;/);
    // The first row of the box is art row 16, an even row: box row r is art row r + 16, so the even rows agree.
    expect(BODY_TOP % 2).toBe(0);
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

  it("(c, R5-9) the cover sits at the tick's box in whole art pixels, above the dither, and an album with no image has the shade face", () => {
    const cover = rule(".trip__cover");
    expect(cover).toMatch(/position:\s*absolute/);
    expect(cover).toMatch(/left:\s*calc\(var\(--x\) \* var\(--px, 1px\)\)/);
    expect(cover).toMatch(/top:\s*calc\(var\(--y\) \* var\(--px, 1px\)\)/);
    expect(cover).toMatch(/width:\s*calc\(var\(--w\) \* var\(--px, 1px\)\)/);
    expect(cover).toMatch(/height:\s*calc\(var\(--h\) \* var\(--px, 1px\)\)/);
    expect(cover).toMatch(/background-color:\s*var\(--elepe-color-shade\)/);
    expect(cover).toMatch(/display:\s*none/);
    expect(rule(".trip[data-cover] .trip__cover")).toMatch(/display:\s*block/);
    // After the dither in the document, so above it.
    expect(css.indexOf(".trip__dither")).toBeLessThan(css.indexOf(".trip__cover"));
  });

  it("(R5-9) the cover has the crate cover's border on every tick: 1 art px `ink` inside its box (border-box), with or without an image, so the picture sits 1 px in and the box's place and size are the tick's", () => {
    const cover = rule(".trip__cover");
    expect(cover).toMatch(/box-sizing:\s*border-box/);
    expect(cover).toMatch(/border:\s*var\(--px, 1px\) solid var\(--elepe-color-ink\)/);
    // The same border as the crate's cover, token for token (`.sleeve-button`: 1 art px solid ink).
    const crate = readFileSync(fileURLToPath(new URL("../../shelf/shelf.css", import.meta.url)), "utf8");
    expect(crate).toMatch(/\.sleeve-button\s*\{[^}]*border:\s*var\(--px, 1px\) solid var\(--elepe-color-ink\)/);
    // The border is on the box, and the box is the cover's own: no tick-dependent rule, no outside ring and no shadow drawn outside the box (R5-8 stays removed).
    expect(css).not.toMatch(/data-cover-ring|box-shadow|outline/);
    expect(css.match(/border/g)).toHaveLength(2);
    expect(cover).toMatch(/width:\s*calc\(var\(--w\) \* var\(--px, 1px\)\)/);
    expect(cover).toMatch(/height:\s*calc\(var\(--h\) \* var\(--px, 1px\)\)/);
    // The no-image box is the same box (shade face, same border), and an image fills what is inside the border.
    expect(cover).toMatch(/background-color:\s*var\(--elepe-color-shade\)/);
    expect(rule(".trip__cover img")).toMatch(/width:\s*100%/);
  });

  it("(R5-9) the disc's two flight shadows paint shade, not ink: one rule on `.trip .trip__shadow` over the scene's ink mask, which the scene keeps", () => {
    expect(rule(".trip .trip__shadow")).toMatch(/^\s*background-color:\s*var\(--elepe-color-shade\);\s*$/);
    // It wins over the scene's `.scene__ink` (one class) by specificity, and is the only place the overlay names it.
    expect(css.match(/trip__shadow/g)).toHaveLength(1);
    const scene = readFileSync(fileURLToPath(new URL("./scene.css", import.meta.url)), "utf8");
    expect(scene).toMatch(/\.scene__ink\s*\{[^}]*background-color:\s*var\(--elepe-color-ink\)/);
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
