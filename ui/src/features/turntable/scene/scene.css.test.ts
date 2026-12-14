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

  it("paints the ink shadow through the shadow sheet as an alpha mask, in ink, at the frame of the shade one", () => {
    const rule = css.match(/\.scene__ink[^{]*\{[^}]*\}/)?.[0] ?? "";
    expect(rule).toMatch(/background-color:\s*var\(--elepe-color-ink\)/);
    expect(rule).toMatch(/mask-repeat:\s*no-repeat/);
    // Same size and position as the sprite's background, so frame k of the mask is frame k of the sheet.
    const sprite = css.match(/\.scene__sprite\s*\{[^}]*\}/)?.[0] ?? "";
    const [size, position] = [/background-size:\s*([^;]+);/, /background-position:\s*([^;]+);/].map((re) => sprite.match(re)?.[1]);
    expect(size).toBeTruthy();
    expect(rule).toContain(`mask-size: ${size}`);
    expect(rule).toContain(`mask-position: ${position}`);
  });

  it("keeps the cover in the bay crisp at its own pixels", () => {
    expect(css).toMatch(/\.scene__cover[^{]*\{[^}]*object-fit:\s*cover/);
    expect(css).not.toMatch(/\.scene__cover[^{]*\{[^}]*image-rendering/);
  });

  it("hides the record layers when it is out and the flat record while it flips", () => {
    expect(css).toMatch(/\[data-slide="out"\][^{]*\{[^}]*display:\s*none/);
    expect(css).toMatch(/\[data-flip\][^{]*\{[^}]*display:\s*none/);
  });

  it("turns the centre label inside its clip, so the clip does not turn with it", () => {
    expect(css).toMatch(/\.scene__label\s+\.center-label\s*\{[^}]*rotate\(var\(--angle/);
    expect(css).not.toMatch(/\.scene__spin/);
  });

  it("the label turns with no transition or animation, so nothing interpolates between steps", () => {
    expect(css).not.toMatch(/\btransition(-[a-z]+)?\s*:/);
    expect(css).not.toMatch(/\banimation(-[a-z]+)?\s*:/);
    expect(css).not.toMatch(/@keyframes/);
    expect(css).not.toMatch(/\bwill-change\s*:\s*[^;]*transform/);
  });

  it("shows the rings of the side that is leaving while the scene is outgoing, and the new side's after", () => {
    expect(css).toMatch(/\[data-outgoing\][^{]*\.scene__rings-in[^{]*\{[^}]*display:\s*none/);
    expect(css).toMatch(/:not\(\[data-outgoing\]\)[^{]*\.scene__rings-out[^{]*\{[^}]*display:\s*none/);
  });
});
