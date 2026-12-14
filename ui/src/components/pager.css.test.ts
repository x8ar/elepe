// @vitest-environment node
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const css = readFileSync(fileURLToPath(new URL("./pager.css", import.meta.url)), "utf8").replace(
  /\/\*[\s\S]*?\*\//g,
  "",
);

/** The declarations of the rule with exactly this selector, or "" when there is none. */
function rule(selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return css.match(new RegExp(`(?:^|\\})\\s*${escaped}\\s*\\{([^}]*)\\}`))?.[1] ?? "";
}

describe("the pager row stays where it is (G3 F18)", () => {
  it("rests on the bottom of the region it is in, so a short last page does not lift it", () => {
    expect(rule(".pager-region")).toMatch(/flex:\s*1 1 auto/);
    expect(rule(".pager")).toMatch(/margin-top:\s*auto/);
  });

  it("keeps at least 2 art px between the content and the pager row", () => {
    expect(rule(".pager-region")).toMatch(/gap:\s*calc\(2 \* var\(--px, 1px\)\)/);
  });
});
