// @vitest-environment node
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// The pixel face as the Vite asset the style sheet loads. `geist` does not
// export this path, so it is reached through node_modules, not the package name.
import pixelFace from "../../node_modules/geist/dist/fonts/geist-pixel/GeistPixel-Square.woff2?url";

const base = fileURLToPath(new URL("./base.css", import.meta.url));
const css = readFileSync(base, "utf8");
const conf = JSON.parse(
  readFileSync(new URL("../../../src-tauri/tauri.conf.json", import.meta.url), "utf8"),
);

/** Every `url(...)` in the style sheet, outside comments. */
function urls(text: string): string[] {
  const uncommented = text.replace(/\/\*[\s\S]*?\*\//g, "");
  return [...uncommented.matchAll(/url\(\s*["']?([^"')]+)["']?\s*\)/g)].map((m) => m[1] ?? "");
}

/** The `@import` targets of the style sheet. */
function imports(text: string): string[] {
  return [...text.matchAll(/@import\s+["']([^"']+)["']/g)].map((m) => m[1] ?? "");
}

const fromBase = (relative: string) => fileURLToPath(new URL(relative, `file://${base}`));
const fromNodeModules = (specifier: string) =>
  fileURLToPath(new URL(`../../node_modules/${specifier}`, import.meta.url));

describe("pixel face", () => {
  it("is shipped by geist at the path the style sheet imports, as a Vite asset", () => {
    expect(pixelFace).toMatch(/GeistPixel-Square\.woff2/);
    expect(existsSync(fromNodeModules("geist/dist/fonts/geist-pixel/GeistPixel-Square.woff2"))).toBe(
      true,
    );
  });

  it("is declared as Geist Pixel from that file", () => {
    expect(css).toMatch(/font-family:\s*"Geist Pixel"/);
    expect(urls(css)).toContain(
      "../../node_modules/geist/dist/fonts/geist-pixel/GeistPixel-Square.woff2",
    );
  });
});

describe("accessible face", () => {
  it("is Atkinson Hyperlegible from the fontsource package, regular and bold", () => {
    expect(imports(css)).toEqual(
      expect.arrayContaining([
        "@fontsource/atkinson-hyperlegible/400.css",
        "@fontsource/atkinson-hyperlegible/700.css",
      ]),
    );
    for (const sheet of imports(css)) {
      expect(existsSync(fromNodeModules(sheet)), sheet).toBe(true);
    }
  });
});

describe("fallback face", () => {
  it("is vendored GNU Unifont with its licence beside it", () => {
    const otf = urls(css).find((url) => url.includes("/unifont/") && url.endsWith(".otf"));
    expect(otf).toBe("../assets/fonts/unifont/unifont-18.0.01.otf");
    expect(existsSync(fromBase(otf ?? ""))).toBe(true);
    const licence = readFileSync(fromBase("../assets/fonts/unifont/OFL-1.1.txt"), "utf8");
    expect(licence).toContain("SIL OPEN FONT LICENSE Version 1.1");
  });

  it("is declared as Unifont, so it can stand in for glyphs the pixel face lacks", () => {
    expect(css).toMatch(/font-family:\s*"Unifont"/);
  });
});

describe("plate face", () => {
  it("is the generated file beside its README, declared as Plate Digits from ../assets/fonts/plate/plate-digits.otf", () => {
    expect(css).toMatch(/font-family:\s*"Plate Digits"/);
    expect(urls(css)).toContain("../assets/fonts/plate/plate-digits.otf");
    expect(existsSync(fromBase("../assets/fonts/plate/plate-digits.otf"))).toBe(true);
    const readme = readFileSync(fromBase("../assets/fonts/plate/README.md"), "utf8");
    expect(readme).toContain("pnpm -C ui font");
    expect(readme).toMatch(/do not edit/i);
  });

  it("holds no third-party font data, so it has no licence file", () => {
    expect(readdirSync(fromBase("../assets/fonts/plate")).sort()).toEqual(["README.md", "plate-digits.otf"]);
  });

  it("is declared after Unifont's face, and blocks until it loads so the counter never flashes the fallback", () => {
    expect(css.indexOf('font-family: "Plate Digits"')).toBeGreaterThan(css.indexOf('font-family: "Unifont"'));
    const block = css.slice(css.indexOf('font-family: "Plate Digits"'));
    expect(block.slice(0, block.indexOf("}"))).toMatch(/font-display:\s*block/);
  });
});

describe("bar face", () => {
  it("is the generated file beside its README, declared as Bar Letters, and blocks until it loads", () => {
    expect(urls(css)).toContain("../assets/fonts/bar/bar-letters.otf");
    const block = css.slice(css.indexOf('font-family: "Bar Letters"'));
    expect(block.slice(0, block.indexOf("}"))).toMatch(/font-display:\s*block/);
    expect(readdirSync(fromBase("../assets/fonts/bar")).sort()).toEqual(["README.md", "bar-letters.otf"]);
    expect(readFileSync(fromBase("../assets/fonts/bar/README.md"), "utf8")).toMatch(/do not edit/i);
  });
});

describe("serving", () => {
  it("loads every font file from the app itself, never from a network address", () => {
    const sources = urls(css);
    expect(sources.length).toBeGreaterThanOrEqual(2);
    for (const source of sources) {
      expect(source, source).not.toMatch(/^(https?:)?\/\//);
      expect(existsSync(fromBase(source)), source).toBe(true);
    }
  });

  it("is covered by a content security policy that only allows the app's own fonts", () => {
    const csp: string = conf.app.security.csp;
    expect(csp).toContain("default-src 'self'");
    // `font-src` falls back to `default-src`, so it must not be widened.
    expect(csp).not.toMatch(/font-src/);
    const dev: string = conf.app.security.devCsp;
    expect(dev).not.toMatch(/font-src/);
  });
});
