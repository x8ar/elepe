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

  it("(R5-9) gives the bay's cover the crate cover's border: 1 art px ink inside its box (border-box), so the picture sits 1 px in and the bay's place and size do not change", () => {
    const rule = css.match(/(?:^|\})\s*\.scene__cover\s*\{([^}]*)\}/)?.[1] ?? "";
    expect(rule).toMatch(/box-sizing:\s*border-box/);
    expect(rule).toMatch(/border:\s*var\(--px, 1px\) solid var\(--elepe-color-ink\)/);
    // The box is still the bay's whole layer; the border is inside it, never outside as a ring or a shadow.
    expect(rule).toMatch(/width:\s*100%/);
    expect(rule).toMatch(/height:\s*100%/);
    expect(rule).toMatch(/object-fit:\s*cover/);
    expect(css).not.toMatch(/\.scene__cover[^{]*\{[^}]*(box-shadow|outline)/);
    expect(css).not.toMatch(/data-cover-ring/);
  });

  it("hides the record layers while the disc is off the platter, and nothing of the old slide is left", () => {
    expect(css).toMatch(/\.scene\[data-away\]\s+\.scene__disc[^{]*\{[^}]*display:\s*none/);
    expect(css).not.toMatch(/data-slide|--dx|--dy/);
    expect(css).not.toMatch(/data-flip/);
  });

  it("hides the full-width art at 70 %, 35 % and the edge, and never at 100 %, where the real record is drawn raised", () => {
    for (const width of ["70", "35", "edge"]) {
      expect(css, width).toMatch(new RegExp(`\\.scene\\[data-squash="${width}"\\]\\s+\\.scene__flat[^{]*\\{[^}]*display:\\s*none`));
    }
    expect(css).not.toMatch(/data-squash="100"/);
  });

  it("shows the squashed art only at its own width: the body and the edge at the three squash steps, the sheen overlay and the ring sets at their widths", () => {
    const rule = (selector: string) => css.match(new RegExp(`${selector.replace(/[.[\]()]/g, "\\$&")}[^{]*\\{([^}]*)\\}`))?.[1] ?? "";
    expect(rule(".scene:not([data-squash]) .scene__flip-shadow")).toMatch(/display:\s*none/);
    for (const width of ["70", "35"]) {
      expect(rule(`.scene:not([data-squash="${width}"]) .scene__sq${width}`), width).toMatch(/display:\s*none/);
    }
    // The body shows at 70, 35 and the edge; the overlay at 70 and 35; each hidden by the other states.
    const body = css.match(/\.scene:not\(\[data-squash="70"\]\):not\(\[data-squash="35"\]\):not\(\[data-squash="edge"\]\)\s+\.scene__sqe[^{]*\{[^}]*display:\s*none/);
    const sheen = css.match(/\.scene:not\(\[data-squash="70"\]\):not\(\[data-squash="35"\]\)\s+\.scene__sqs[^{]*\{[^}]*display:\s*none/);
    expect([body !== null, sheen !== null]).toEqual([true, true]);
  });

  it("raises the disc layers by --lift alone, in whole art pixels, and never moves the flip's shadow", () => {
    expect(css).toMatch(/\.scene__disc\s*\{[^}]*translate\(0, calc\(var\(--lift\) \* var\(--px, 1px\) \* -1\)\)/);
    expect(css).toMatch(/\.scene\s*\{[^}]*--lift:\s*0;/);
    expect(css).not.toContain("--shadow");
    const shadowRules = [...css.matchAll(/([^{}]+)\{([^}]*)\}/g)].filter(([, selector]) => selector!.includes(".scene__flip-shadow"));
    expect(shadowRules.length).toBeGreaterThan(0);
    for (const [, selector, body] of shadowRules) {
      expect(body, selector).not.toMatch(/(?:^|[;\s])(transform|translate|top|margin(-[a-z]+)?)\s*:/);
    }
  });

  it("draws the raised record and its shadow above the strobe band, as the prototype's are, and the arm above them", () => {
    expect(css).toMatch(/\.scene\[data-squash\]\s+\.scene__disc[^{]*\{[^}]*z-index:\s*1;/);
    expect(css).toMatch(/\.scene\[data-squash\]\s+\.scene__flip-shadow[^{]*\{[^}]*z-index:\s*1;/);
    expect(css).toMatch(/\.scene__over\s*\{[^}]*z-index:\s*2;/);
  });

  it("no sprite is scaled at run time: scale, scaleX and zoom appear only on the vector label", () => {
    const rules = [...css.matchAll(/([^{}]+)\{([^}]*)\}/g)];
    for (const [, selector, body] of rules) {
      if (/scale|zoom/i.test(body!)) expect(selector, body).toMatch(/\.center-label/);
    }
    expect(css).not.toMatch(/\bzoom\s*:/);
    expect(css).not.toMatch(/image-rendering:\s*(auto|smooth)/);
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

  it("shows the label of the record that is leaving while the scene is outgoing, and the new record's after (R4-7)", () => {
    // The leaving label comes first: the new record's is the sibling that follows it, hidden while the first is shown.
    expect(css).toMatch(/\.scene:not\(\[data-outgoing\]\)[^{]*\.center-label--out[^{]*\{[^}]*display:\s*none/);
    expect(css).toMatch(/\.scene\[data-outgoing\][^{]*\.center-label--out\s*\+\s*\.center-label[^{]*\{[^}]*display:\s*none/);
  });

  it("shows the rings of the side that is leaving while the scene is outgoing, and the new side's after", () => {
    expect(css).toMatch(/\[data-outgoing\][^{]*\.scene__rings-in[^{]*\{[^}]*display:\s*none/);
    expect(css).toMatch(/:not\(\[data-outgoing\]\)[^{]*\.scene__rings-out[^{]*\{[^}]*display:\s*none/);
  });

  it("the vector label is the one layer scaled at run time: a scaleX of --squash after the turn, moved by --squash-shift, and only a transform differs", () => {
    const rule = css.match(/\.scene__label\s+\.center-label\s*\{([^}]*)\}/)?.[1] ?? "";
    expect(rule).toMatch(/transform:\s*scaleX\(var\(--squash, 1\)\)\s+rotate\(var\(--angle, 0deg\)\)/);
    expect(rule).toMatch(/translate:\s*calc\(var\(--squash-shift, 0\) \* var\(--px, 1px\)\)\s+0/);
    expect([...rule.matchAll(/([a-z-]+)\s*:/g)].map((m) => m[1]).sort()).toEqual(["transform", "translate"]);
    // The base rule of the svg is untouched: it is the layer's whole box, as at rest.
    expect(css).toMatch(/\.center-label\s*\{[^}]*display:\s*block;[^}]*width:\s*100%;[^}]*height:\s*100%/);
  });

  it("hides the label and its ring on the edge frame and nowhere else", () => {
    expect(css).toMatch(/\.scene\[data-squash="edge"\]\s+\.scene__no-edge[^{]*\{[^}]*display:\s*none/);
    expect(css.match(/\.scene__no-edge/g)).toHaveLength(1);
  });

  it("paints the platter mat in shade through the record's silhouette, at the sprite's own size and position, only while the record flips or the trip's disc is away", () => {
    const rule = css.match(/\.scene__mat\s*\{([^}]*)\}/)?.[1] ?? "";
    expect(rule).toMatch(/background-color:\s*var\(--elepe-color-shade\)/);
    // It overrides the ink of the mask rule it shares its mask with, so it comes after it.
    expect(css.indexOf(".scene__mat")).toBeGreaterThan(css.indexOf(".scene__ink"));
    expect(css).toMatch(/\.scene:not\(\[data-squash\]\):not\(\[data-trip-away\]\)\s+\.scene__mat[^{]*\{[^}]*display:\s*none/);
    // Under the shadow and the body, and no higher than they are: not part of the lift and not above the strobe.
    expect(rule).not.toMatch(/z-index|transform/);
    expect(css).not.toMatch(/\.scene__mat[^{]*\{[^}]*z-index/);
  });

  it("hides the bay's cover while the trip overlay draws it, and nothing else of the bay (5.69k)", () => {
    const rule = css.match(/\.scene\[data-trip-cover\]\s+\.scene__bay\s*\{([^}]*)\}/)?.[1] ?? "";
    expect(rule).toMatch(/visibility:\s*hidden/);
    expect(rule).not.toMatch(/display|opacity/);
  });

  it("never hides, raises or moves the spindle (R3-2, a pin: green from the start): no rule names it and the layer carries none of the classes the rules above act on", () => {
    expect(css).not.toMatch(/spindle/);
    // Every rule that hides, lifts or squashes a layer selects by a class, and the spindle layer has none but the sprite's own.
    const acted = [...css.matchAll(/\.(scene__(?:disc|flat|sqe|sqs|sq70|sq35|no-edge|flip-shadow|label|rings-in|rings-out|mat|bay|over|shadow))\b/g)].map((m) => m[1]);
    expect(new Set(acted).size).toBeGreaterThan(8);
    expect(css).toMatch(/\.scene__sprite\s*\{/);
  });
});
