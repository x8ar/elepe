// @vitest-environment node
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { KEY_CHROME, KEY_SIDE_CHROME } from "../features/window/textMetrics";

const read = (name: string) =>
  readFileSync(fileURLToPath(new URL(name, import.meta.url)), "utf8").replace(
    /\/\*[\s\S]*?\*\//g,
    "",
  );
const css = read("./atoms.css");
const base = read("../styles/base.css");

/** A length written in art pixels, as `var(--px, 1px)` or `calc(N * var(--px, 1px))`, as a number. */
function artPixels(length: string): number {
  const times = /^calc\(\s*([\d.]+)\s*\*\s*var\(--px, 1px\)\s*\)$/.exec(length.trim());
  if (times) return Number(times[1]);
  if (length.trim() === "var(--px, 1px)") return 1;
  throw new Error(`not a length in art pixels: ${length}`);
}

describe("the shelf panel's edges (R3-7)", () => {
  it("has `mist` on its right and bottom edges, as in the reference: the default `sage` edge would vanish on the chassis", () => {
    const rule = /\.device__panel\s*\{([^}]*)\}/.exec(css)?.[1] ?? "";

    expect(rule).toMatch(
      /border-color:\s*var\(--elepe-color-ink\)\s+var\(--elepe-color-mist\)\s+var\(--elepe-color-mist\)\s+var\(--elepe-color-ink\)/,
    );
  });

  it("leaves every other panel as it was: ink on the top and left, sage on the right and bottom", () => {
    const rule = /\.panel\s*\{([^}]*)\}/.exec(css)![1]!;

    expect(rule).toMatch(
      /border-color:\s*var\(--elepe-color-ink\)\s+var\(--elepe-color-sage\)\s+var\(--elepe-color-sage\)\s+var\(--elepe-color-ink\)/,
    );
  });
});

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

  it("insets the display glass 1 art px at the top and left and 2 at the bottom and right (mockup 06)", () => {
    const rule = /\.display\s*\{([^}]*)\}/.exec(css)![1]!;
    const inset = /clip-path:\s*inset\(([^;]*)\)\s*;/.exec(rule)![1]!;
    // top right bottom left, each a whole number of art pixels
    const sides = inset.match(/calc\([^)]*\)\)|var\(--px, 1px\)/g)!.map(artPixels);

    expect(sides).toEqual([1, 2, 2, 1]);
  });

  it("stacks the frame glints above the CRT and below the text", () => {
    const z = (selector: string) => Number(new RegExp(`${selector.replace(".", "\\.")}\\s*\\{[^}]*z-index:\\s*(\\d+)`).exec(css)?.[1]);

    expect(z(".display__frame")).toBeGreaterThan(0);
    expect(z(".display__body")).toBeGreaterThan(z(".display__frame"));
  });

  it("never scrolls: a panel and the display body are overflow hidden and have no scrollbar styling", () => {
    expect(css).toMatch(/\.panel\s*\{[^}]*overflow:\s*hidden/);
    expect(css).toMatch(/\.display__body\s*\{[^}]*overflow:\s*hidden/);
    expect(css).not.toMatch(/overflow(?:-[xy])?:\s*(?:auto|scroll|overlay)/);
    expect(css).not.toMatch(/::-webkit-scrollbar/);
  });
});

const TONES = ["ink", "shade", "sage", "mist"];
const tone = (declarations: string, property: string) =>
  new RegExp(`(?:^|[;\\s])${property}:\\s*var\\(--elepe-color-([a-z]+)\\)`).exec(declarations)?.[1];

describe("the main key", () => {
  it("has the light face, and only that, so hover and the press change it as they do any key", () => {
    const main = /\.pixel-button\[data-main\]\s*\{([^}]*)\}/.exec(css)?.[1]?.trim();

    expect(main).toBe("background: var(--elepe-color-mist);");
  });
});

describe("hover and press feedback (G3 F26)", () => {
  const HOVER = /\.pixel-button:hover:not\(:disabled\):not\(\[aria-disabled="true"\]\):not\(:active\)\s*\{([^}]*)\}/;
  const idle = /\.pixel-button\s*\{([^}]*)\}/.exec(css)![1]!;
  const pressed = /\.pixel-button:active:not\(:disabled\):not\(\[aria-disabled="true"\]\)\s*\{([^}]*)\}/.exec(css)![1]!;

  it("every key has a hover tone distinct from idle and pressed, from palette tones only", () => {
    const hover = HOVER.exec(css)?.[1] ?? "";

    expect(TONES).toContain(tone(hover, "background"));
    expect(TONES).toContain(tone(hover, "color"));
    // idle is the sage face; pressed keeps the face and swaps the edges; hover is a face of its own
    expect(tone(hover, "background")).not.toBe(tone(idle, "background"));
    expect(tone(hover, "background")).not.toBe(tone(pressed, "background") ?? tone(idle, "background"));
    // and it is a different face from the states that already use one: the one in use (mist), a key that is off (shade)
    expect(["mist", "shade"]).not.toContain(tone(hover, "background"));
    // the light text of the dark face keeps its contrast: mist on ink
    expect([tone(hover, "background"), tone(hover, "color")]).toEqual(["ink", "mist"]);
  });

  it("is not shown on a key that is off, and gives way to the press", () => {
    expect(css).toMatch(HOVER);
    expect(css).not.toMatch(/\.pixel-button:hover\s*\{/);
  });
});

describe("text metrics in the style sheets", () => {
  it("sets the line height of each face from its line variable, in art pixels", () => {
    expect(base).toMatch(
      /:root\s*\{[^}]*line-height:\s*calc\(var\(--text-line-pixel, \d+\) \* var\(--px, 1px\)\)/,
    );
    expect(base).toMatch(
      /:root\[data-font="accessible"\]\s*\{[^}]*line-height:\s*calc\(var\(--text-line-accessible, \d+\) \* var\(--px, 1px\)\)/,
    );
  });

  it("gives a key the padding and border the metrics count: line + 4 art pixels", () => {
    const rule = /\.pixel-button\s*\{([^}]*)\}/.exec(css)![1]!;
    const padding = /padding:\s*(var\(--px, 1px\))\s/.exec(rule)![1]!;
    const border = /border:\s*(var\(--px, 1px\))\s+solid/.exec(rule)![1]!;

    expect(2 * (artPixels(padding) + artPixels(border))).toBe(KEY_CHROME);
  });

  it("gives a key the border and padding to the left and right of its label that bounds.test counts: 6", () => {
    const rule = /\.pixel-button\s*\{([^}]*)\}/.exec(css)![1]!;
    const [, across] = /padding:\s*(var\(--px, 1px\))\s+(calc\([^)]*\)\))/.exec(rule)!.slice(1);
    const border = /border:\s*(var\(--px, 1px\))\s+solid/.exec(rule)![1]!;

    expect(2 * (artPixels(across!) + artPixels(border))).toBe(KEY_SIDE_CHROME);
    expect(KEY_SIDE_CHROME).toBe(6);
  });

  it("makes a key at least --key-w art pixels wide, so a word's key lands on the grid (G3 F15)", () => {
    const rule = /\.pixel-button\s*\{([^}]*)\}/.exec(css)![1]!;

    expect(rule).toMatch(/min-width:\s*calc\(var\(--key-w, 0\) \* var\(--px, 1px\)\)/);
  });

  it("reads a length in art pixels from both spellings", () => {
    expect(artPixels("var(--px, 1px)")).toBe(1);
    expect(artPixels("calc(3 * var(--px, 1px))")).toBe(3);
  });
});
