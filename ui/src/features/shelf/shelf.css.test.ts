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
