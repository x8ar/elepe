// @vitest-environment node
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const css = readFileSync(fileURLToPath(new URL("./history.css", import.meta.url)), "utf8").replace(
  /\/\*[\s\S]*?\*\//g,
  "",
);

/** The declarations of the rule with exactly this selector, or "" when there is none. */
function rule(selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return css.match(new RegExp(`(?:^|\\})\\s*${escaped}\\s*\\{([^}]*)\\}`))?.[1] ?? "";
}

const TWO = "calc(2 * var(--px, 1px))";

describe("the history panel's rows (G3 F18)", () => {
  it("is one column of the height the view gives it, a gap between its rows, so the pager rests at the bottom", () => {
    const history = rule(".history");

    expect(history).toMatch(/display:\s*flex/);
    expect(history).toMatch(/flex-direction:\s*column/);
    expect(history).toContain(`gap: ${TWO}`);
    expect(history).toContain("height: calc(var(--panel-h) * var(--px, 1px))");
  });

  it("has no air of its own under the heading and the groups: the gaps are the column's", () => {
    expect(rule(".history__heading")).not.toMatch(/margin/);
    expect(rule(".history__group")).not.toMatch(/margin/);
  });

  it("puts 2 art px between the Back key and the heading under it", () => {
    expect(rule(".history__back")).toContain(`margin-bottom: ${TWO}`);
  });
});

describe("the history's Try again key", () => {
  it("does not stretch to the column that holds it: it keeps the width of its own words", () => {
    expect(rule(".history__action")).toMatch(/align-self:\s*flex-start/);
  });
});
