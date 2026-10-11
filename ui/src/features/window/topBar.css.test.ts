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
    // topBar is 15 art px tall and the buttons are 9 x 9.
    expect(css).toMatch(/height:\s*calc\(15 \* var\(--px/);
    expect(css).toMatch(/width:\s*calc\(9 \* var\(--px/);
    expect(css).toMatch(/height:\s*calc\(9 \* var\(--px/);
  });

  it("keeps the wordmark out of the way of the drag region and shows a focus ring on the bar", () => {
    expect(css).toMatch(/\.top-bar__wordmark[^{]*\{[^}]*pointer-events:\s*none/);
    expect(css).toMatch(/\.top-bar[^{]*:focus-visible[^{]*\{[^}]*outline:/);
  });

  it("shows the pressed and expanded states with a filled button", () => {
    expect(css).toMatch(/\[aria-pressed="true"\]/);
    expect(css).toMatch(/\[aria-expanded="true"\]/);
  });
});
