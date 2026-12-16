// @vitest-environment node
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const css = readFileSync(fileURLToPath(new URL("./shelf.css", import.meta.url)), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

/** The body of the rule with exactly this selector. */
const rule = (selector: string): string =>
  css.match(new RegExp(`(?:^|\\})\\s*${selector.replace(/[.[\]()="*^$]/g, "\\$&")}\\s*\\{([^}]*)\\}`))?.[1] ?? "";

describe("the crate's entrance motion (R3-5)", () => {
  it("plays only under data-flip: the page itself has no animation, so showing the panel again replays nothing", () => {
    expect(rule(".crate__page")).not.toMatch(/animation/);
    expect(rule(".crate__page")).not.toMatch(/transition/);
    expect(rule(".crate__page[data-flip]")).toMatch(/animation:\s*crate-in 333ms steps\(4\) both/);
    expect(rule('.crate__page[data-flip][data-direction="previous"]')).toMatch(/animation-name:\s*crate-in-back/);
  });

  it("no rule of the style sheet animates the crate page except under data-flip", () => {
    const animated = [...css.matchAll(/([^{}]+)\{([^}]*animation[^}]*)\}/g)].map(([, selector]) => selector!.trim());

    expect(animated).toEqual([
      ".crate__page[data-flip]",
      '.crate__page[data-flip][data-direction="previous"]',
      // ...and the media query that turns that same slide off
      "@media (prefers-reduced-motion: reduce)",
    ]);
  });

  it("has no slide at all under reduced motion", () => {
    expect(css).toMatch(/prefers-reduced-motion: reduce\)\s*\{\s*\.crate__page\[data-flip\]\s*\{[^}]*animation:\s*none/);
  });

  it("does not hide the slide by delaying it or fading the cover: no delay, opacity or visibility rule on the page", () => {
    const page = [rule(".crate__page"), rule(".crate__page[data-flip]")].join(" ");

    expect(page).not.toMatch(/animation-delay|opacity|visibility|filter/);
    expect(css).not.toMatch(/@keyframes[^{]*\{[^}]*\{[^}]*opacity/);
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

  it("sets the key rows in the middle of the panel and lets the status line clip, so a long message never grows a row", () => {
    expect(rule(".crate__keys")).toMatch(/justify-content:\s*center/);
    expect(css).toMatch(/\.crate__announce,\s*\.crate__status\s*\{[^}]*overflow:\s*hidden/);
  });
});
