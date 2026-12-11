// @vitest-environment node
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL(".", import.meta.url));

/** Every file under `dir` that ends in one of `extensions` (the vendored assets have no styles of ours). */
function filesUnder(dir: string, extensions: string[]): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === "assets" ? [] : filesUnder(path, extensions);
    return extensions.some((extension) => name.endsWith(extension)) ? [path] : [];
  });
}

const stripComments = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, "");

/** The declarations of an `overflow`, `overflow-x` or `overflow-y` that let a box scroll. */
function scrollingOverflows(css: string): string[] {
  const found: string[] = [];
  for (const [, property, value] of stripComments(css).matchAll(/(?:^|[;{\s])(overflow(?:-[xy])?)\s*:\s*([^;}]*)/g)) {
    if (/\b(auto|scroll|overlay)\b/.test(value!)) found.push(property!);
  }
  return found;
}

/** The scrollbar styling that only makes sense on a box that scrolls. */
function scrollbarStyling(css: string): string[] {
  return [...stripComments(css).matchAll(/::-webkit-scrollbar[\w-]*|(?:^|[;{\s])scrollbar-[a-z-]+\s*:/g)].map(
    ([match]) => match.trim(),
  );
}

/** The declarations the rule for exactly `selector` holds ("" when there is none). */
function rule(css: string, selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\#]/g, "\\$&");
  const lf = stripComments(css).replace(/\r\n/g, "\n");
  return lf.match(new RegExp(`(?:^|\\})\\s*${escaped}\\s*\\{([^}]*)\\}`))?.[1] ?? "";
}

const sheets = filesUnder(root, [".css"]);

describe("no scrolling in the style sheets", () => {
  it("finds the style sheets", () => {
    expect(sheets.length).toBeGreaterThan(5);
  });

  it.each(sheets.map((file) => [file.slice(root.length), file]))(
    "%s has no overflow, overflow-x or overflow-y of auto, scroll or overlay",
    (_name, file) => {
      expect(scrollingOverflows(readFileSync(file as string, "utf8"))).toEqual([]);
    },
  );

  it.each(sheets.map((file) => [file.slice(root.length), file]))(
    "%s has no ::-webkit-scrollbar or scrollbar- declaration",
    (_name, file) => {
      expect(scrollbarStyling(readFileSync(file as string, "utf8"))).toEqual([]);
    },
  );

  it("no component sets a scrolling overflow inline", () => {
    const sources = filesUnder(root, [".ts", ".tsx"]).filter((file) => !/\.test\.tsx?$/.test(file));
    const inline = sources.filter((file) =>
      /overflow(?:X|Y)?["']?\s*:\s*["'](?:auto|scroll|overlay)["']/.test(readFileSync(file, "utf8")),
    );

    expect(sources.length).toBeGreaterThan(50);
    expect(inline).toEqual([]);
  });

  it("html, body and #root are overflow hidden and do not chain a scroll to the window", () => {
    const base = readFileSync(join(root, "styles", "base.css"), "utf8");
    const block = rule(base, "html,\nbody,\n#root");

    expect(block).toMatch(/overflow:\s*hidden/);
    expect(block).toMatch(/overscroll-behavior:\s*none/);
  });

  it("the panel and the display body, which used to scroll, are overflow hidden", () => {
    const atoms = readFileSync(join(root, "components", "atoms.css"), "utf8");

    expect(rule(atoms, ".panel")).toMatch(/overflow:\s*hidden/);
    expect(rule(atoms, ".display__body")).toMatch(/overflow:\s*hidden/);
  });
});

describe("the scrolling checks themselves", () => {
  it("flag every scrolling overflow, in each property and in a two-value shorthand", () => {
    expect(scrollingOverflows(".a { overflow: auto; }")).toEqual(["overflow"]);
    expect(scrollingOverflows(".a { overflow-x: scroll }")).toEqual(["overflow-x"]);
    expect(scrollingOverflows(".a{overflow-y:overlay}")).toEqual(["overflow-y"]);
    expect(scrollingOverflows(".a { overflow: hidden auto }")).toEqual(["overflow"]);
  });

  it("let hidden, clip and visible through, and a commented-out scroll", () => {
    expect(scrollingOverflows(".a { overflow: hidden } .b { overflow-x: clip; overflow-y: visible }")).toEqual([]);
    expect(scrollingOverflows("/* overflow: auto */ .a { overscroll-behavior: auto }")).toEqual([]);
  });

  it("flag the scrollbar pseudo-elements and the scrollbar- properties", () => {
    expect(scrollbarStyling(".a::-webkit-scrollbar-thumb { width: 1px }")).toEqual(["::-webkit-scrollbar-thumb"]);
    expect(scrollbarStyling(".a { scrollbar-width: none; scrollbar-color: red blue }")).toEqual([
      "scrollbar-width:",
      "scrollbar-color:",
    ]);
    expect(scrollbarStyling(".a { overscroll-behavior: none }")).toEqual([]);
  });
});
