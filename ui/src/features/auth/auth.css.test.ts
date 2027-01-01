// @vitest-environment node
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { LOGO_ROWS } from "./GuideView";

const css = readFileSync(fileURLToPath(new URL("./auth.css", import.meta.url)), "utf8");

/** The stylesheet without its comments, as its rules: each selector with its declarations. */
const rules = (sheet: string) =>
  [...sheet.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]+)\{([^}]*)\}/g)].flatMap(([, selectors, body]) =>
    selectors!.split(",").map((selector) => ({ selector: selector.trim(), body: body! })),
  );

/** The specificity of a selector made of classes and element names: classes count 10, elements 1. */
const weight = (selector: string): number =>
  10 * (selector.match(/\.[\w-]+/g)?.length ?? 0) + (selector.match(/(^|\s)[a-z][\w-]*/g)?.length ?? 0);

describe("auth style sheet", () => {
  it("lets a word wider than the box (the setting name) break, as wrapLines counts it", () => {
    expect(css).toMatch(/\.auth__body\s*\{[^}]*overflow-wrap:\s*anywhere/);
  });
});

const declarations = (selector: string) => rules(css).find((rule) => rule.selector === selector)?.body ?? "";
const art = (n: number) => `calc\\(${n} \\* var\\(--px, 1px\\)\\)`;

// The measures of the approved screens (design, "The approved screens").
describe("a page of the session screen", () => {
  it("is a column as tall as the panel, 5 art px between blocks, by a selector over the panel's margin", () => {
    const page = declarations(".auth.auth");

    expect(page).toMatch(/display:\s*flex/);
    expect(page).toMatch(/flex-direction:\s*column/);
    expect(page).toMatch(new RegExp(`gap:\\s*${art(5)}`));
    expect(page).toMatch(/height:\s*calc\(var\(--panel-h\) \* var\(--px, 1px\)\)/);
    expect(page).toMatch(/margin:\s*0;/);
    // the panel gives its sections a margin, which this has to weigh more than
    expect(weight(".auth.auth")).toBeGreaterThan(weight(".device__panel > section"));
  });

  it("draws the logo whole, at its size in art px, and lets it take 20 rows of the page", () => {
    const logo = declarations(".auth .auth__logo");

    expect(logo).toMatch(/display:\s*inline-block/);
    expect(logo).toMatch(new RegExp(`width:\\s*${art(71)}`));
    expect(logo).toMatch(new RegExp(`height:\\s*${art(24)}`));
    expect(logo).toMatch(/sprites\/logo\.png/);
    expect(logo).toMatch(/0 0 \/ 100% 100% no-repeat/);
    expect(logo).toMatch(/image-rendering:\s*pixelated/);
    // LOGO_ROWS: its 24, less 1 above and 3 under it
    expect(logo).toMatch(/margin:\s*calc\(-1 \* var\(--px, 1px\)\) 0 calc\(-3 \* var\(--px, 1px\)\)/);
    expect(LOGO_ROWS).toBe(24 - 1 - 3);
  });

  it("keeps 1 art px above and under the key, and 4 between keys", () => {
    expect(declarations(".auth .auth__row")).toMatch(/margin:\s*var\(--px, 1px\) 0/);
    expect(declarations(".auth .auth__row")).toMatch(new RegExp(`gap:\\s*${art(4)}`));
    // "Copied" stands beside its key, in the middle of it
    expect(declarations(".auth .auth__row")).toMatch(/align-items:\s*center/);
  });

  it("keeps a second row of keys as far under the first as two keys of a row are apart", () => {
    // the 5 between blocks and the 1 under the first row, less 2
    expect(declarations(".auth .auth__row + .auth__row")).toMatch(new RegExp(`margin-top:\\s*${art(-2)}`));
  });

  it("keeps the keys at one end of the bottom row 4 art px apart", () => {
    expect(declarations(".auth .auth__foot div")).toMatch(/display:\s*flex/);
    expect(declarations(".auth .auth__foot div")).toMatch(new RegExp(`gap:\\s*${art(4)}`));
  });

  it("rests the bottom row 1 art px above the end of the panel, its two ends apart", () => {
    const foot = declarations(".auth .auth__foot");

    expect(foot).toMatch(/margin-top:\s*auto/);
    expect(foot).toMatch(/margin-bottom:\s*var\(--px, 1px\)/);
    expect(foot).toMatch(/justify-content:\s*space-between/);
  });

  it("puts a text that took another's place on a dark band", () => {
    const band = declarations(".auth .auth__alert");

    expect(band).toMatch(/background:\s*var\(--elepe-color-ink\)/);
    expect(band).toMatch(/padding:\s*calc\(2 \* var\(--px, 1px\)\) calc\(3 \* var\(--px, 1px\)\)/);
  });
});

describe("the guide", () => {
  it("puts the heading at the left and its number at the right, on one row", () => {
    const head = declarations(".auth .auth__head");

    expect(head).toMatch(/display:\s*flex/);
    expect(head).toMatch(/justify-content:\s*space-between/);
    expect(head).toMatch(/white-space:\s*nowrap/);
  });

  it("shows the text to copy in a pressed-in slip, a row each part, selectable", () => {
    const slip = declarations(".auth .auth__copy");

    expect(slip).toMatch(/padding:\s*calc\(2 \* var\(--px, 1px\)\)/);
    expect(slip).toMatch(/border:\s*var\(--px, 1px\) solid var\(--elepe-color-ink\)/);
    expect(slip).toMatch(/border-bottom-color:\s*var\(--elepe-color-sage\)/);
    expect(slip).toMatch(/white-space:\s*nowrap/);
    expect(slip).toMatch(/user-select:\s*text/);
    expect(declarations(".auth .auth__copy span")).toMatch(/display:\s*block/);
  });
});

describe("the drawing", () => {
  it("is a dark band 66 high, as wide as the panel, resting on the bottom keys 5 above them", () => {
    const sketch = declarations(".auth .auth__sketch");

    expect(sketch).toMatch(/margin-top:\s*auto/);
    expect(sketch).toMatch(/height:\s*calc\(var\(--sketch-h\) \* var\(--px, 1px\)\)/);
    expect(sketch).toMatch(/background:\s*var\(--elepe-color-ink\)/);
    expect(sketch).toMatch(/overflow:\s*hidden/);
    expect(sketch).toMatch(/flex:\s*none/);
    expect(sketch).not.toMatch(/width/);
    // the bottom row gives its own room to the drawing, and keeps the page's 5 art px
    expect(declarations(".auth .auth__sketch + .auth__foot")).toMatch(/margin-top:\s*0/);
  });

  it("dims its words in sage", () => {
    expect(declarations(".auth .auth__words[data-dim]")).toMatch(/color:\s*var\(--elepe-color-sage\)/);
    expect(declarations(".auth .auth__words")).toMatch(/white-space:\s*nowrap/);
  });
});

describe("the box for the Client ID", () => {
  const box = () => declarations(".auth .auth__box");

  it("is two rows of light paper, as wide as its text metrics say", () => {
    expect(box()).toMatch(/width:\s*calc\(var\(--box-w\) \* var\(--px, 1px\)\)/);
    expect(box()).toMatch(/height:\s*calc\(2lh \+ 6 \* var\(--px, 1px\)\)/);
    expect(box()).toMatch(/padding:\s*calc\(2 \* var\(--px, 1px\)\);/);
    expect(box()).toMatch(/background:\s*var\(--elepe-color-mist\)/);
    expect(box()).toMatch(/color:\s*var\(--elepe-color-ink\)/);
  });

  it("breaks anywhere and neither scrolls nor resizes", () => {
    expect(box()).toMatch(/overflow:\s*hidden/);
    expect(box()).toMatch(/word-break:\s*break-all/);
    expect(box()).toMatch(/resize:\s*none/);
  });
});
