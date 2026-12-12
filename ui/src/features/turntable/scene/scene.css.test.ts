// @vitest-environment node
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const css = readFileSync(fileURLToPath(new URL("./scene.css", import.meta.url)), "utf8").replace(
  /\/\*[\s\S]*?\*\//g,
  "",
);

describe("scene style sheet", () => {
  it("draws sprites pixelated, in whole art pixels, never smoothed", () => {
    expect(css).toMatch(/image-rendering:\s*pixelated/);
    expect(css).not.toMatch(/image-rendering:\s*(auto|smooth|crisp-edges)/);
    expect(css).toMatch(/\(var\(--x\) \+ var\(--ox, 0\)\) \* var\(--px/);
    expect(css).toMatch(/background-size:/);
  });

  it("paints only with palette tokens", () => {
    expect(css).not.toMatch(/#[0-9a-f]{3,8}\b/i);
    expect(css).not.toMatch(/\b(rgb|rgba|hsl|hsla|oklch|oklab)\(/i);
    const tokens = [...css.matchAll(/var\(--elepe-color-([a-z-]+)\)/g)].map((m) => m[1]);
    for (const token of tokens) expect(["ink", "shade", "sage", "mist"], token).toContain(token);
  });

  it("keeps the cover in the bay crisp at its own pixels", () => {
    expect(css).toMatch(/\.scene__cover[^{]*\{[^}]*object-fit:\s*cover/);
    expect(css).not.toMatch(/\.scene__cover[^{]*\{[^}]*image-rendering/);
  });

  it("hides the record layers when it is out and the flat record while it flips", () => {
    expect(css).toMatch(/\[data-slide="out"\][^{]*\{[^}]*display:\s*none/);
    expect(css).toMatch(/\[data-flip\][^{]*\{[^}]*display:\s*none/);
  });

  it("shows the rings of the side that is leaving while the scene is outgoing, and the new side's after", () => {
    expect(css).toMatch(/\[data-outgoing\][^{]*\.scene__rings-in[^{]*\{[^}]*display:\s*none/);
    expect(css).toMatch(/:not\(\[data-outgoing\]\)[^{]*\.scene__rings-out[^{]*\{[^}]*display:\s*none/);
  });
});
