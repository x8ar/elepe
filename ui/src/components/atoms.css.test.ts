// @vitest-environment node
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const read = (name: string) =>
  readFileSync(fileURLToPath(new URL(name, import.meta.url)), "utf8").replace(
    /\/\*[\s\S]*?\*\//g,
    "",
  );
const css = read("./atoms.css");

describe("atom style sheet", () => {
  it("paints only with the four palette tones, through their tokens", () => {
    expect(css).not.toMatch(/#[0-9a-f]{3,8}\b/i);
    expect(css).not.toMatch(/\b(rgb|rgba|hsl|hsla|oklch|oklab)\(/i);
    const tokens = [...css.matchAll(/var\(--elepe-color-([a-z-]+)\)/g)].map((m) => m[1]);
    expect(tokens.length).toBeGreaterThan(0);
    for (const token of tokens) expect(["ink", "shade", "sage", "mist"], token).toContain(token);
  });

  it("places a rectangle in whole art pixels from layout.json custom properties", () => {
    expect(css).toMatch(/\.placed[^{]*\{[^}]*left:\s*calc\(var\(--x\) \* var\(--px/);
    expect(css).toMatch(/\.placed[^{]*\{[^}]*height:\s*calc\(var\(--h\) \* var\(--px/);
  });

  it("draws the bevel as flat square borders, never rounded or blurred", () => {
    expect(css).toMatch(/\.pixel-button[^{]*\{[^}]*border-radius:\s*0/);
    expect(css).not.toMatch(/blur\(|gradient\(/);
    expect(css).not.toMatch(/border-radius:\s*[1-9]/);
  });

  it("rings the focus with 2 art pixels: mist inside, ink outside", () => {
    expect(css).toMatch(
      /\.focus-ring[^{]*:focus-visible[^{]*\{[^}]*box-shadow:[^;]*0 0 0 var\(--px, 1px\) var\(--elepe-color-mist\),[^;]*0 0 0 calc\(2 \* var\(--px, 1px\)\) var\(--elepe-color-ink\)/,
    );
  });

  it("scrolls long content inside a panel with a pixel scrollbar in palette tones", () => {
    expect(css).toMatch(/\.panel[^{]*\{[^}]*overflow-y:\s*auto/);
    expect(css).toMatch(/::-webkit-scrollbar\b/);
    expect(css).toMatch(/::-webkit-scrollbar-thumb/);
  });
});
