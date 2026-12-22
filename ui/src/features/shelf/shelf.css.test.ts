// @vitest-environment node
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const css = readFileSync(fileURLToPath(new URL("./shelf.css", import.meta.url)), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

/** The body of the rule with exactly this selector. */
const rule = (selector: string): string =>
  css.match(new RegExp(`(?:^|\\})\\s*${selector.replace(/[.[\]()="*+^$]/g, "\\$&")}\\s*\\{([^}]*)\\}`))?.[1] ?? "";

/** The stylesheet without its comments, as its rules: each selector with its declarations. */
const rules = (sheet: string) =>
  [...sheet.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]+)\{([^}]*)\}/g)].flatMap(([, selectors, body]) =>
    selectors!.split(",").map((selector) => ({ selector: selector.trim(), body: body! })),
  );

/** The specificity of a selector made of classes and element names: classes count 10, elements 1. */
const weight = (selector: string): number =>
  10 * (selector.match(/\.[\w-]+/g)?.length ?? 0) + (selector.match(/(^|\s)[a-z][\w-]*/g)?.length ?? 0);

/** The weight of the reset in `device.css` that zeroes the margin of `element` inside the device. */
const reset = (element: string): number => {
  const device = readFileSync(fileURLToPath(new URL("../../styles/device.css", import.meta.url)), "utf8");
  const zero = rules(device).find(({ selector, body }) => selector === `.device ${element}` && /margin:\s*0;/.test(body));
  expect(zero, `the reset of ${element}`).toBeDefined();
  return weight(zero!.selector);
};

describe("the crate's flip is not a CSS animation (R2-D1)", () => {
  it("has no `crate-in` slide and no `data-flip` mark left: a step hook on the shared clock plays the flip", () => {
    expect(css).not.toMatch(/crate-in/);
    expect(css).not.toMatch(/data-flip/);
    expect(css).not.toMatch(/data-direction/);
  });

  it("animates nothing at all in the crate, so there is no old slide to turn off under reduced motion either", () => {
    expect(css).not.toMatch(/animation|@keyframes|transition|prefers-reduced-motion/);
    expect(rule(".crate__page")).not.toMatch(/animation|transition|transform/);
  });
});

describe("the moving sleeve of a flip (R2-D1, variant A)", () => {
  const sleeve = rule(".crate__sleeve");
  const picture = rule(".crate__sleeve .sleeve-button__cover");

  it("is clipped by the lip box, which clips at its bounds and takes no click", () => {
    expect(rule(".crate__lip")).toMatch(/overflow:\s*hidden/);
    expect(rule(".crate__lip")).toMatch(/pointer-events:\s*none/);
  });

  it("is the button's size and moves only by its top, in whole art pixels: no transform, no scale, no left", () => {
    expect(sleeve).toMatch(/position:\s*absolute/);
    expect(sleeve).toMatch(/top:\s*calc\(var\(--drop\) \* var\(--px, 1px\)\)/);
    expect(sleeve).toMatch(/width:\s*calc\(var\(--crate-cover\) \* var\(--px, 1px\)\)/);
    expect(sleeve).toMatch(/height:\s*calc\(var\(--crate-cover\) \* var\(--px, 1px\)\)/);
    expect(sleeve).toMatch(/left:\s*0/);
    expect(sleeve).not.toMatch(/transform|scale|translate/);
  });

  it("has a 1 px `ink` edge and a `mist` top highlight of one row over the picture's first, in the four tones, with no blur and no alpha", () => {
    const highlight = rule(".crate__sleeve::after");

    expect(sleeve).toMatch(/border:\s*var\(--px, 1px\) solid var\(--elepe-color-ink\)/);
    expect(sleeve).toMatch(/box-sizing:\s*border-box/);
    expect(highlight).toMatch(/background:\s*var\(--elepe-color-mist\)/);
    expect(highlight).toMatch(/height:\s*var\(--px, 1px\)/);
    expect(highlight).toMatch(/width:\s*100%/);
    expect(`${sleeve} ${highlight} ${picture}`).not.toMatch(/blur|rgba?\(|opacity|gradient|filter|border-radius:\s*[1-9]/);
  });

  it("draws its cover at the real resolution of the picture: filled to the box, never scaled by a transform, smoothed or filtered", () => {
    expect(picture).toMatch(/width:\s*100%/);
    expect(picture).toMatch(/height:\s*100%/);
    expect(picture).toMatch(/display:\s*block/);
    expect(picture).not.toMatch(/transform|scale|filter|image-rendering:\s*(auto|smooth)/);
  });
});

describe("the crate's face: its parts are boxes placed by the layout (R3-7)", () => {
  const TONES = ["ink", "shade", "sage", "mist"];
  const toneOf = (rules: string) => [...rules.matchAll(/var\(--elepe-color-([a-z]+)\)/g)].map((m) => m[1]);

  it("is as tall as the panel's inner box and holds its parts where `placed` puts them, not in a flow", () => {
    const crate = rule(".crate");

    expect(crate).toMatch(/position:\s*relative/);
    expect(crate).toMatch(/height:\s*calc\(var\(--crate-h\) \* var\(--px, 1px\)\)/);
    expect(crate).not.toMatch(/flex|grid|gap/);
  });

  it("draws a sleeve behind the cover as a box in the tones: a 1 px `ink` outline, a face and a top edge, no blur and no alpha", () => {
    const base = rule(".crate__behind");
    const near = rule('.crate__behind[data-depth="1"]');
    const far = rule('.crate__behind[data-depth="2"]');

    expect(base).toMatch(/border:\s*var\(--px, 1px\) solid var\(--elepe-color-ink\)/);
    expect(base).toMatch(/box-sizing:\s*border-box/);
    // the nearer sleeve: a `sage` face with a `mist` top edge; the farther one: `shade` with a `sage` top edge
    expect(near).toMatch(/background:\s*var\(--elepe-color-sage\)/);
    expect(near).toMatch(/box-shadow:\s*inset 0 var\(--px, 1px\) 0 0 var\(--elepe-color-mist\)/);
    expect(far).toMatch(/background:\s*var\(--elepe-color-shade\)/);
    expect(far).toMatch(/box-shadow:\s*inset 0 var\(--px, 1px\) 0 0 var\(--elepe-color-sage\)/);
    expect(`${base} ${near} ${far}`).not.toMatch(/blur|rgba?\(|opacity|gradient|border-radius:\s*[1-9]/);
  });

  it("draws the ledge as a box: an `ink` outline, a `mist` row and a `sage` row, no blur and no alpha", () => {
    const ledge = rule(".crate__ledge");

    expect(ledge).toMatch(/border:\s*var\(--px, 1px\) solid var\(--elepe-color-ink\)/);
    expect(ledge).toMatch(/box-sizing:\s*border-box/);
    expect(ledge).toMatch(/background:\s*var\(--elepe-color-sage\)/);
    expect(ledge).toMatch(/box-shadow:\s*inset 0 var\(--px, 1px\) 0 0 var\(--elepe-color-mist\)/);
    expect(ledge).not.toMatch(/blur|rgba?\(|opacity|gradient|border-radius:\s*[1-9]/);
  });

  it("uses the four tones and no other colour for the sleeves behind and the ledge", () => {
    const parts = [rule(".crate__behind"), rule('.crate__behind[data-depth="1"]'), rule('.crate__behind[data-depth="2"]'), rule(".crate__ledge")].join(" ");

    expect(toneOf(parts).length).toBeGreaterThan(6);
    for (const tone of toneOf(parts)) expect(TONES).toContain(tone);
    expect(parts).not.toMatch(/#[0-9a-f]{3,8}\b/i);
  });

  it("puts the sleeves behind under the cover and the ledge level with it, none of them taking a click", () => {
    expect(rule(".crate__behind")).toMatch(/pointer-events:\s*none/);
    expect(rule(".crate__ledge")).toMatch(/pointer-events:\s*none/);
  });

  it("sets the key rows in the middle of the panel, and lets the two lines and the status line clip, so a long text never grows a row", () => {
    expect(rule(".crate__keys")).toMatch(/justify-content:\s*center/);
    expect(css).toMatch(
      /\.crate__counter,\s*\.crate__title,\s*\.crate__status\s*\{[^}]*overflow:\s*hidden[^}]*min-width:\s*0/,
    );
    expect(css).not.toMatch(/crate__announce/);
  });

  it("has no third line: the artists are in the title's line, so no rule is left for a `.crate__artists` box (R3-9, variant A)", () => {
    expect(css).not.toMatch(/crate__artists/);
  });

  it("centres the two lines and the status line over the centred cover and keys; one that overflows still starts at the left (R3-9)", () => {
    // Centred by the line box: a line wider than its box is start aligned by CSS, so a moving text begins at its first letter.
    expect(css).toMatch(
      /\.crate__counter,\s*\.crate__title,\s*\.crate__status\s*\{[^}]*text-align:\s*center/,
    );
  });

  it("does not undo the centring below the lines: no crate rule sets a start or left alignment, and a FitLine is a block that takes the line's alignment (R3-9; a pin)", () => {
    const marquee = readFileSync(fileURLToPath(new URL("../../components/marquee.css", import.meta.url)), "utf8");

    const crateRules = [...css.matchAll(/([^{}]+)\{([^}]*)\}/g)].filter(([, selector]) => /\.crate/.test(selector!));

    expect(crateRules.length).toBeGreaterThan(5);
    for (const [, selector, body] of crateRules) expect(body, selector).not.toMatch(/text-align:\s*(left|start)/);
    expect(marquee).toMatch(/\.marquee\s*\{[^}]*display:\s*block/);
    expect(marquee).not.toMatch(/\.(marquee|fit-line)\s*\{[^}]*text-align/);
  });

  it("keeps the keys of a row 4 art px apart: their outlines are 1 px outside each box, so 2 px of panel show between them (R3-9)", () => {
    expect(rule(".crate__keys")).toMatch(/gap:\s*calc\(4 \* var\(--px, 1px\)\)/);
  });

  it("sets no colour on the three lines, so they are `mist` on `shade` like the panel, and never `sage` (R3-9; a pin)", () => {
    const text = [rule(".crate__counter"), rule(".crate__title"), rule(".crate__artists")].join(" ");

    expect(text).not.toMatch(/color/);
    expect(css).not.toMatch(/\.crate__(counter|title|artists)[^{]*\{[^}]*sage/);
    expect(rule(".crate")).not.toMatch(/color/);
  });
});

describe("the open sleeve's keys and air (R5)", () => {
  const air = /calc\(2 \* var\(--px, 1px\)\)/;

  it("sets its keys in one row, side by side from the left edge with the 2 art px gap: Close, then Put it on (R5-12)", () => {
    const keys = rule(".sleeve__keys");

    expect(keys).toMatch(/display:\s*flex/);
    expect(keys).toMatch(new RegExp(`gap:\\s*${air.source}`));
    // the keys pack from the start: nothing spreads them to the two ends (R5-11) or centres them
    expect(keys).not.toMatch(/justify-content:\s*(space-between|space-around|space-evenly|center|flex-end|end|right)/);
    expect(keys).not.toMatch(/margin-(left|inline-start|inline)/);
  });

  it("leaves Close at the left when it is alone, and pushes nothing to the right with a margin (R5-12)", () => {
    // a row that packs from the start keeps a single key at the left; a `margin-left: auto` on Close (R5-1) would send it right
    expect(css).not.toMatch(/\.sleeve__keys[^{]*\.close-key/);
    expect(css).not.toMatch(/\.sleeve__keys[^{]*>[^{]*\{[^}]*margin-left/);
    expect(rule(".sleeve__keys")).not.toMatch(/margin-left|justify-content:\s*(flex-end|end|right)/);
  });

  it("keeps 2 art px of air under every side heading (R5-2)", () => {
    expect(rule(".side .side__heading")).toMatch(new RegExp(`margin-bottom:\\s*${air.source}`));
  });

  it("gives that air more weight than the heading reset of the device, which would take it away", () => {
    const heading = rules(css).find(({ selector, body }) => selector.endsWith(".side__heading") && /margin-bottom:/.test(body))!;

    expect(weight(heading.selector)).toBeGreaterThan(reset("h4"));
  });

  it("keeps 2 art px of air above a side heading that follows another side on the page, and none above the first (R5-2)", () => {
    expect(rule(".side + .side")).toMatch(new RegExp(`margin-top:\\s*${air.source}`));
    expect(rule(".side")).not.toMatch(/margin-top/);
  });

  it("keeps 2 art px of air between the pager row and the key row, and between the key row and the bottom of the panel (R5-2)", () => {
    const keys = rule(".sleeve__keys");

    expect(keys).toMatch(new RegExp(`margin-top:\\s*${air.source}`));
    expect(keys).toMatch(new RegExp(`margin-bottom:\\s*${air.source}`));
  });

  it("draws the heading as text, so the space between the side and its time is a real one and not a collapsed flex gap (R5-3)", () => {
    expect(rule(".side .side__heading")).not.toMatch(/display:\s*(inline-)?(flex|grid)|gap/);
  });
});
