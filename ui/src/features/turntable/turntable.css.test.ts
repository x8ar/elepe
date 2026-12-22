// @vitest-environment node
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const css = readFileSync(fileURLToPath(new URL("./turntable.css", import.meta.url)), "utf8").replace(
  /\/\*[\s\S]*?\*\//g,
  "",
);

/** The declarations of the rule with exactly this selector, or "" when there is none. */
function rule(selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return css.match(new RegExp(`(?:^|\\})\\s*${escaped}\\s*\\{([^}]*)\\}`))?.[1] ?? "";
}

/** The four tones, darkest first. */
const TONES = ["ink", "shade", "sage", "mist"];
const toneOf = (declarations: string, property: string) =>
  declarations.match(new RegExp(`${property}:\\s*var\\(--elepe-color-([a-z]+)\\)`))?.[1];

const tokens = readFileSync(fileURLToPath(new URL("../../styles/tokens.css", import.meta.url)), "utf8");
const colour = (name: string) => new RegExp(`--elepe-color-${name}:\\s*(#[0-9a-f]{6});`, "i").exec(tokens)![1]!;
const luminance = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
};
const ratio = (a: string, b: string) => {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light! + 0.05) / (dark! + 0.05);
};
const px = (n: number) => `calc\\(${n} \\* var\\(--px, 1px\\)\\)`;

const BAR = ".turntable progress";
const TRACK = ".turntable progress::-webkit-progress-bar";
const FILLS = [".turntable progress::-webkit-progress-value", ".turntable progress::-moz-progress-bar"];

describe("the progress bar on the display", () => {
  it("uses only palette tones: no colour in the sheet is outside the four", () => {
    expect(css).not.toMatch(/#[0-9a-f]{3,8}\b/i);
    expect(css).not.toMatch(/\b(rgb|rgba|hsl|hsla|oklch|oklab)\(/i);
    expect(css).not.toMatch(/accent-color|-webkit-appearance:\s*progress-bar/i);
    for (const [, token] of css.matchAll(/var\(--elepe-color-([a-z-]+)\)/g)) {
      expect(TONES, token).toContain(token);
    }
  });

  it("drops the browser's own look and its accent colour", () => {
    expect(rule(BAR)).toMatch(/appearance:\s*none/);
    expect(rule(BAR)).toMatch(/border:\s*0/);
    expect(rule(BAR)).toMatch(/border-radius:\s*0/);
  });

  it("draws the track in the dark tone and the fill in the light one", () => {
    const track = toneOf(rule(TRACK), "background");
    expect(track).toBe("ink");
    for (const selector of FILLS) {
      const fill = toneOf(rule(selector), "background");
      expect(fill, selector).toBe("mist");
      expect(TONES.indexOf(fill!)).toBeGreaterThan(TONES.indexOf(track!));
    }
  });

  it("has a whole-pixel height set by the display layout (4 art px unless two lines leave less) and square edges", () => {
    // `--progress-height` is displayRows(m).progress, in art px: 4, or 2 at 2x and 4x accessible
    expect(rule(BAR)).toMatch(/height:\s*calc\(var\(--progress-height, 4\) \* var\(--px, 1px\)\)/);
    for (const selector of [TRACK, ...FILLS]) {
      expect(rule(selector), selector).toMatch(/border-radius:\s*0/);
      expect(rule(selector), selector).toMatch(/border:\s*0/);
    }
  });
});

describe("the progress element and the rows sit where the display layout puts them", () => {
  it("the progress element paints only the four tones, track, fill and edges", () => {
    for (const selector of [BAR, TRACK, ...FILLS]) {
      const declarations = rule(selector);
      const colours = [...declarations.matchAll(/(?:background|background-color|border-color|color):\s*([^;]+);/g)];

      expect(colours.length > 0 || selector === BAR, selector).toBe(true);
      for (const [, value] of colours) expect(value, selector).toMatch(/^var\(--elepe-color-(ink|shade|sage|mist)\)$/);
      // edges: no border, no radius, no outline, no shadow, so nothing but the track and the fill is drawn
      expect(declarations, selector).toMatch(/border:\s*0/);
      expect(declarations, selector).not.toMatch(/box-shadow|outline|accent-color/);
    }
    // whole art pixels: the height is art px times --px, and the bar is as wide as the text column
    expect(rule(BAR)).toMatch(/height:\s*calc\(var\(--progress-height, 4\) \* var\(--px, 1px\)\)/);
    expect(rule(BAR)).toMatch(/width:\s*calc\(var\(--row-w\) \* var\(--px, 1px\)\)/);
  });

  it("the rows and the bar are placed from the layout's variables, not from offsets of their own", () => {
    expect(rule(".display__row")).toMatch(/position:\s*absolute/);
    expect(rule(".display__row")).toMatch(/left:\s*calc\(var\(--row-x\) \* var\(--px, 1px\)\)/);
    expect(rule(".display__row")).toMatch(/width:\s*calc\(var\(--row-w\) \* var\(--px, 1px\)\)/);
    expect(rule(".turntable__title")).toMatch(/top:\s*calc\(var\(--title-y\) \* var\(--px, 1px\)\)/);
    expect(rule(".turntable__line")).toMatch(/top:\s*calc\(var\(--line-y\) \* var\(--px, 1px\)\)/);
    expect(rule(BAR)).toMatch(/position:\s*absolute/);
    expect(rule(BAR)).toMatch(/left:\s*calc\(var\(--row-x\) \* var\(--px, 1px\)\)/);
    expect(rule(BAR)).toMatch(/top:\s*calc\(var\(--progress-y\) \* var\(--px, 1px\)\)/);
    expect(css).not.toMatch(/\.display__row[^{]*\{[^}]*(margin|padding)/);
  });
});

describe("the display's second row", () => {
  // Row 2 holds the heading alone (R2-3, resolved by the plate counter): the clock is on the plate, so
  // the heading takes the whole 172 art px row, and the row never grows past its box.
  it("lets the heading take the row and shrink below its text", () => {
    expect(rule(".display__row h2")).toMatch(/flex:\s*1 1 0/);
    expect(rule(".display__row h2")).toMatch(/min-width:\s*0/);
  });

  it("styles no clock in the row: a time keeps its own width only where a track list shows one", () => {
    expect(css).not.toMatch(/\.turntable__line[^{]*\.turntable__time/);
    expect(rule(".turntable__time")).toMatch(/flex:\s*none/);
    expect(rule(".turntable__time")).toMatch(/white-space:\s*nowrap/);
  });
});

describe("the sleeve back while the sleeve moves", () => {
  // The dialog is mounted from the first step so the keyboard and assistive
  // technology reach it at once, but the moving box is what the listener sees.
  const MOVING = '.sleeve-back[data-moving="true"]';

  it("is not drawn and takes no pointer, the flap being what is seen", () => {
    expect(rule(MOVING)).toMatch(/opacity:\s*0/);
    expect(rule(MOVING)).toMatch(/pointer-events:\s*none/);
  });

  it("is not hidden from the keyboard or assistive technology", () => {
    expect(rule(MOVING)).not.toBe("");
    expect(rule(MOVING)).not.toMatch(/display:\s*none|visibility:\s*hidden/);
  });
});

describe("the sleeve back card (G3 P4, variant C)", () => {
  const card = rule(".panel.sleeve-back");

  it("is a mist paper card with a 1 px ink border and a 2 px hard ink shadow to the right and below", () => {
    expect(toneOf(card, "background")).toBe("mist");
    expect(toneOf(card, "color")).toBe("ink");
    expect(card).toMatch(/border:\s*var\(--px, 1px\) solid var\(--elepe-color-ink\)/);
    expect(card).toMatch(new RegExp(`box-shadow:\\s*${px(2)} ${px(2)} 0 0 var\\(--elepe-color-ink\\)`));
  });

  it("leaves room for the 3 px band at the top and sets the ink and shade text", () => {
    expect(card).toMatch(new RegExp(`padding:\\s*${px(6)} ${px(3)} ${px(3)}`));
    expect(rule(".sleeve-back__band")).toMatch(new RegExp(`height:\\s*${px(3)}`));
    expect(toneOf(rule(".sleeve-back .turntable__time"), "color")).toBe("shade");
    expect(toneOf(rule(".sleeve-back__artist"), "color")).toBe("shade");
    expect(toneOf(rule(".sleeve-back .turntable__tracks button"), "color")).toBe("ink");
  });

  it("a previewed side reads as the track keys do: the same entry, in ink, with no key under it", () => {
    const row = rule(".turntable__tracks .turntable__track");
    expect(row).toMatch(/border-bottom:\s*var\(--px, 1px\) solid var\(--elepe-color-ink\)/);
    expect(row).toMatch(/padding:\s*var\(--px, 1px\) 0 0/);
    expect(toneOf(rule(".sleeve-back .turntable__tracks .turntable__track"), "color")).toBe("ink");
  });

  it("a side key is a whole number of art px wide, the letter centred in it", () => {
    const key = rule(".turntable__side");
    expect(key).toMatch(/box-sizing:\s*border-box/);
    expect(key).toMatch(/width:\s*calc\(var\(--side-key\) \* var\(--px, 1px\)\)/);
    expect(key).toMatch(/padding-left:\s*0/);
    expect(key).toMatch(/padding-right:\s*0/);
  });

  it("ink and shade on mist keep 12.43:1 and 5.80:1", () => {
    expect(ratio(colour("ink"), colour("mist"))).toBeCloseTo(12.43, 2);
    expect(ratio(colour("shade"), colour("mist"))).toBeCloseTo(5.8, 2);
  });

  it("draws the 28 px label disc with a 1 px ink rim", () => {
    const disc = rule(".sleeve-back__disc");
    expect(disc).toMatch(new RegExp(`width:\\s*${px(28)}`));
    expect(disc).toMatch(new RegExp(`height:\\s*${px(28)}`));
    expect(disc).toMatch(/border:\s*var\(--px, 1px\) solid var\(--elepe-color-ink\)/);
    expect(disc).toMatch(/border-radius:\s*50%/);
  });

  it("the moving sleeve box takes the pointer, so a click on it never reaches the device behind (G3 F5)", () => {
    expect(rule(".sleeve-flap")).toMatch(/pointer-events:\s*auto/);
    expect(rule(".sleeve-flap")).not.toMatch(/pointer-events:\s*none/);
  });

  it("holds the bottom region at its reserved height, asking or not", () => {
    for (const selector of [".sleeve-back .pager--stacked", ".sleeve-back .turntable__confirm"]) {
      expect(rule(selector), selector).toMatch(/min-height:\s*calc\(var\(--bottom-height\) \* var\(--px, 1px\)\)/);
    }
  });
});

describe("the Drop/Lift key (G3 D1)", () => {
  it("draws the two frames of the keys sheet, pixelated, and picks one with --frame", () => {
    const key = rule(".drop-lift");
    expect(key).toMatch(/background-image:\s*url\("\.\.\/\.\.\/assets\/sprites\/keys\.png"\)/);
    expect(key).toMatch(new RegExp(`background-size:\\s*${px(68)} ${px(28)}`));
    expect(key).toMatch(new RegExp(`background-position:\\s*calc\\(var\\(--frame\\) \\* -34 \\* var\\(--px, 1px\\)\\) 0`));
    expect(key).toMatch(/image-rendering:\s*pixelated/);
  });

  it("is sized by its placed box: only the button fills it, so the drawn-only span keeps its own size", () => {
    expect(rule(".drop-lift")).not.toMatch(/\b(width|height):/);
    expect(rule("button.drop-lift")).toMatch(/width:\s*100%/);
    expect(rule("button.drop-lift")).toMatch(/height:\s*100%/);
  });
});

describe("the side counter on the plate (R2-D4)", () => {
  const text = rule(".plate__text");

  it("draws the plate font at 5 art px with a line of 5 art px, mist on the shade glass", () => {
    expect(text).toMatch(/font-family:\s*"Plate Digits",\s*"Geist Pixel",\s*"Unifont",\s*monospace/);
    expect(text).toMatch(new RegExp(`font-size:\\s*${px(5)}`));
    expect(text).toMatch(new RegExp(`line-height:\\s*${px(5)}`));
    expect(toneOf(text, "color")).toBe("mist");
    // the glass is the chassis' shade face, so the text sets no background of its own
    expect(text).not.toMatch(/background/);
  });

  it("is the only rule that uses the plate font", () => {
    const using = [...css.matchAll(/(?:^|\})\s*([^{}]+)\{([^}]*)\}/g)].filter(([, , body]) =>
      /Plate Digits/.test(body ?? ""),
    );

    expect(using.map(([, selector]) => selector?.trim())).toEqual([".plate__text"]);
  });

  it("sits 5 art px from the top of the plate (glass row 4) and starts at the glass column `--text-x`", () => {
    // The glass starts 1 art px inside the plate's outline, so the text rows are 4 to 8 of the glass and
    // the text's left edge is `1 + --text-x` art px from the plate's left edge. `--text-x` is the layout of
    // `plateLayout` (the centred box of the side's worst case, the text right-aligned in it), never CSS.
    expect(text).toMatch(/position:\s*absolute/);
    expect(text).toMatch(new RegExp(`top:\\s*${px(5)}`));
    expect(text).toMatch(/left:\s*calc\(\(1 \+ var\(--text-x, 0\)\) \* var\(--px, 1px\)\)/);
    expect(text).not.toMatch(/\b(right|bottom|margin|padding|text-indent|letter-spacing):/);
  });

  it("does not wrap, has no ligatures, kerning or letter spacing", () => {
    expect(text).toMatch(/white-space:\s*nowrap/);
    expect(text).toMatch(/font-kerning:\s*none/);
    expect(text).toMatch(/font-variant-ligatures:\s*none/);
    expect(text).not.toMatch(/letter-spacing|word-spacing/);
  });

  it("puts the text over the glints and the glints over the lines", () => {
    expect(rule(".plate")).toMatch(/isolation:\s*isolate/);
    expect(rule(".plate")).toMatch(/pointer-events:\s*none/);
    expect(rule(".plate__frame")).toMatch(/z-index:\s*1/);
    expect(text).toMatch(/z-index:\s*2/);
  });

  it("is static: no animation, transition or transform, so reduced motion needs no case", () => {
    for (const selector of [".plate", ".plate__frame", ".plate__text"]) {
      expect(rule(selector), selector).not.toBe("");
      expect(rule(selector), selector).not.toMatch(/animation|transition|transform|@keyframes/);
    }
  });
});

describe("the sleeve back under Settings", () => {
  it("has no shadow while Settings is open: its 2 art px would show beside the panel", () => {
    expect(rule(".turntable[data-settings] .panel.sleeve-back")).toMatch(/box-shadow:\s*none/);
  });

  it("has its shadow back once Settings closes: the card's own rule still casts it", () => {
    expect(rule(".panel.sleeve-back")).toMatch(
      new RegExp(`box-shadow:\\s*${px(2)}\\s+${px(2)}\\s+0\\s+0\\s+var\\(--elepe-color-ink\\)`),
    );
  });
});
