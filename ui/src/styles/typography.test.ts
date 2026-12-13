import { readFileSync } from "node:fs";
import { join } from "node:path";

import { applyToRoot } from "../features/preferences/startPreferences";
import { trackTextSize } from "../features/window/textSize";

// Vitest hands style sheets back empty, so the file is read as text and
// injected into the jsdom document, which resolves the cascade.
const css = readFileSync(join(import.meta.dirname, "base.css"), "utf8");

/** The rules, without comments, `@import` and `@font-face` (jsdom cannot load fonts). */
const rules = css
  .replace(/\/\*[\s\S]*?\*\//g, "")
  .replace(/@import[^;]+;/g, "")
  .replace(/@font-face\s*\{[^}]*\}/g, "");

const root = document.documentElement;
const fakeWindow = (innerWidth: number) => ({
  innerWidth,
  addEventListener: () => undefined,
  removeEventListener: () => undefined,
});

beforeAll(() => {
  const style = document.createElement("style");
  style.textContent = rules;
  document.head.append(style);
});

afterEach(() => {
  root.removeAttribute("data-font");
  root.removeAttribute("data-crt");
  for (const name of ["--text-k", "--text-cap", "--text-size"]) root.style.removeProperty(name);
});

const stack = () => getComputedStyle(root).fontFamily;

describe("font stack", () => {
  it("is Geist Pixel, then Unifont for characters Geist Pixel lacks, by default", () => {
    applyToRoot(root, { alwaysOnTop: false, accessibleFont: false, crt: true, windowScale: null });

    expect(root.getAttribute("data-font")).toBe("pixel");
    expect(stack()).toMatch(/^"?Geist Pixel"?,\s*"?Unifont"?/);
  });

  it("is Atkinson Hyperlegible, then Unifont, when the accessible font is on", () => {
    applyToRoot(root, { alwaysOnTop: false, accessibleFont: true, crt: true, windowScale: null });

    expect(root.getAttribute("data-font")).toBe("accessible");
    expect(stack()).toMatch(/^"?Atkinson Hyperlegible"?,\s*"?Unifont"?/);
  });

  it("switches back to the pixel face when the accessible font is turned off", () => {
    applyToRoot(root, { alwaysOnTop: false, accessibleFont: true, crt: true, windowScale: null });
    applyToRoot(root, { alwaysOnTop: false, accessibleFont: false, crt: true, windowScale: null });

    expect(stack()).toMatch(/^"?Geist Pixel"?/);
  });

  it("keeps a generic family last, so a missing file never leaves the text unstyled", () => {
    applyToRoot(root, { alwaysOnTop: false, accessibleFont: false, crt: true, windowScale: null });
    expect(stack()).toMatch(/(monospace|sans-serif)$/);
    applyToRoot(root, { alwaysOnTop: false, accessibleFont: true, crt: true, windowScale: null });
    expect(stack()).toMatch(/(monospace|sans-serif)$/);
  });
});

describe("text size in the style sheet", () => {
  it("sets the pixel face at the exact size the tracker puts on the root", () => {
    expect(rules).toMatch(/font-size:\s*var\(--text-size[,)]/);
  });

  it("sets the accessible face from the same cap height", () => {
    // Cap height divided by Atkinson's cap ratio, written in the style sheet.
    expect(rules).toMatch(/\[data-font="accessible"\][^{]*\{[^}]*font-size:\s*calc\(var\(--text-cap[^)]*\)\s*\/\s*0\.668\)/);
  });

  it.each([
    [200, 1],
    [400, 1],
    [600, 1],
    [800, 2],
  ])("tracks k at a %i px window as %i", (width, k) => {
    trackTextSize(fakeWindow(width), root);

    expect(root.style.getPropertyValue("--text-k")).toBe(String(k));
  });
});
