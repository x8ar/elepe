// @vitest-environment node
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const css = readFileSync(fileURLToPath(new URL("./marquee.css", import.meta.url)), "utf8").replace(
  /\/\*[\s\S]*?\*\//g,
  "",
);
const rule = (selector: string) =>
  css.match(new RegExp(`${selector.replace(/\./g, "\\.")}\\s*\\{[^}]*\\}`))?.[0] ?? "";

describe("marquee style sheet", () => {
  it("lets the reveal panel wrap instead of inheriting the line's nowrap", () => {
    expect(rule(".marquee__full")).toMatch(/white-space:\s*normal/);
    expect(rule(".fit-line")).toMatch(/white-space:\s*nowrap/);
  });

  it("draws the pause glyph in the text colour, in whole art pixels", () => {
    const glyph = rule(".marquee__pause");
    expect(glyph).not.toBe("");
    expect(glyph).toMatch(/currentColor/);
    expect(glyph).not.toMatch(/#[0-9a-f]{3,8}\b|\b(rgb|rgba|hsl|hsla)\(/i);
    expect(glyph.replace(/var\([^)]*\)/g, "")).not.toMatch(/[\d.]+px\b/);
    expect(glyph).toMatch(/var\(--px/);
  });
});
