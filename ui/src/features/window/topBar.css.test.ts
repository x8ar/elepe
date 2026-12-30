// @vitest-environment node
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const css = readFileSync(fileURLToPath(new URL("./topBar.css", import.meta.url)), "utf8").replace(
  /\/\*[\s\S]*?\*\//g,
  "",
);

describe("top bar style sheet", () => {
  it("paints only with the four palette tones, through their tokens", () => {
    expect(css).not.toMatch(/#[0-9a-f]{3,8}\b/i);
    expect(css).not.toMatch(/\b(rgb|rgba|hsl|hsla|oklch|oklab)\(/i);
    const tokens = [...css.matchAll(/var\(--elepe-color-([a-z-]+)\)/g)].map((m) => m[1]);
    expect(tokens.length).toBeGreaterThan(0);
    for (const token of tokens) {
      expect(["ink", "shade", "sage", "mist"], token).toContain(token);
    }
  });

  it("sizes the bar and its buttons in art pixels from --px, as laid out in layout.json", () => {
    expect(css).toMatch(/width:\s*calc\(9 \* var\(--px/);
    expect(css).toMatch(/height:\s*calc\(9 \* var\(--px/);
  });

  it("keeps the wordmark out of the way of the drag region and shows a focus ring on the bar", () => {
    expect(css).toMatch(/\.top-bar__wordmark[^{]*\{[^}]*pointer-events:\s*none/);
    expect(css).toMatch(/\.top-bar[^{]*:focus-visible[^{]*\{[^}]*outline:/);
  });

  it("blinks the word twice in 4 seconds, and not at all with reduced motion", () => {
    expect(css).toMatch(/\.top-bar__word\s*\{[^}]*animation:\s*top-bar-word 2s step-end 2;/);
    expect(css).toMatch(/prefers-reduced-motion: reduce\)\s*\{\s*\.top-bar__word\s*\{\s*animation:\s*none/);
  });

  it("sets the word smaller than the wordmark at every scale and in both faces: capitals of 14 to its 19", () => {
    expect(css).toMatch(/\.top-bar__word\s*\{[^}]*--dot:\s*calc\(var\(--text-cap, 19px\) \/ 9\.5\)/);
    expect(css).toMatch(/\.top-bar__word svg\s*\{[^}]*height:\s*calc\(9 \* var\(--dot\)\)/);
    expect(css).toMatch(/data-font="accessible"\] \.top-bar__word\s*\{[^}]*font-size:\s*calc\(7 \* var\(--dot\) \/ 0\.668\)/);
  });

  it("shows the pressed and expanded states with a filled button", () => {
    expect(css).toMatch(/\[aria-pressed="true"\]/);
    expect(css).toMatch(/\[aria-expanded="true"\]/);
  });
});
