// @vitest-environment node
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));

/** Every style sheet under `ui/src`, with its comments taken out. */
function styleSheets(): { file: string; css: string }[] {
  return readdirSync(root, { recursive: true, encoding: "utf8" })
    .filter((file) => file.endsWith(".css"))
    .map((file) => ({
      file: relative(root, join(root, file)).replaceAll("\\", "/"),
      css: readFileSync(join(root, file), "utf8").replace(/\/\*[\s\S]*?\*\//g, ""),
    }));
}

describe("text colours (brand.md, Contrast)", () => {
  it("never draws text in `sage`: on `shade` it reaches 2.6:1 and on `mist` 2.3:1, under the 4.5:1 a text pair needs", () => {
    const sage = styleSheets().flatMap(({ file, css }) =>
      [...css.matchAll(/([^{}]+)\{([^}]*)\}/g)]
        .filter(([, , body]) => /(^|[;\s])color:\s*var\(--elepe-color-sage\)/.test(body!))
        .map(([, selector]) => `${file}: ${selector!.trim()}`),
    );

    expect(sage).toEqual([]);
  });
});
