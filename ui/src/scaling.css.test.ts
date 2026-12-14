// @vitest-environment node
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL(".", import.meta.url));

function cssFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === "assets" ? [] : cssFiles(path);
    return name.endsWith(".css") ? [path] : [];
  });
}

/** Declarations that place or size a box (font sizing is the text size module's). */
const BOX = /(?:^|[;{\s])(left|top|right|bottom|width|height|min-width|min-height|max-width|max-height|gap|padding|margin)(?:-[a-z]+)?\s*:\s*([^;}]+)/g;

describe("integer scaling in the style sheets", () => {
  const files = cssFiles(root);

  it("finds the style sheets", () => {
    expect(files.length).toBeGreaterThan(5);
  });

  it.each(files.map((file) => [file.slice(root.length), file]))(
    "%s sizes and places boxes in art pixels (--px), never in fixed device pixels",
    (_name, file) => {
      const css = readFileSync(file as string, "utf8").replace(/\/\*[\s\S]*?\*\//g, "")
        // The visually hidden text is 1 device pixel by definition, not a box on the stage.
        .replace(/\.sr-only\s*\{[^}]*\}/g, "");
      const offenders: string[] = [];
      for (const [, property, value] of css.matchAll(BOX)) {
        const withoutScale = value!.replaceAll("var(--px, 1px)", "").replaceAll("var(--px)", "");
        if (/\d(?:\.\d+)?(?:px|rem|em)\b/.test(withoutScale)) offenders.push(`${property}: ${value}`);
      }
      expect(offenders).toEqual([]);
    },
  );
});
