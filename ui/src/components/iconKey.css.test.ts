// @vitest-environment node
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import manifest from "../assets/sprites/manifest.json";

const css = readFileSync(fileURLToPath(new URL("./iconKey.css", import.meta.url)), "utf8").replace(
  /\/\*[\s\S]*?\*\//g,
  "",
);

/** The declarations of the rule whose selector is exactly `selector`. */
function rule(selector: string): string {
  for (const match of css.matchAll(/([^{}]+)\{([^}]*)\}/g)) {
    if ((match[1] ?? "").trim() === selector) return match[2] ?? "";
  }
  return "";
}

const frame = (icon: string) =>
  /--frame:\s*(\d+)/.exec(rule(`.icon-key[data-icon="${icon}"] .icon-key__glyph`))?.[1];

describe("icon keys draw the icons sheet", () => {
  it("takes play, pause and back from frames 0, 1 and 2, pixelated, in whole art pixels", () => {
    expect([frame("play"), frame("pause"), frame("back")]).toEqual(["0", "1", "2"]);
    const glyph = rule(".icon-key__glyph");
    expect(glyph).toMatch(/url\([^)]*sprites\/icons\.png["']?\)/);
    expect(glyph).toMatch(/image-rendering:\s*pixelated/);
    const { frame: size, count } = manifest.sheets.icons;
    expect(glyph).toContain(
      `background-size: calc(${count * size.w} * var(--px, 1px)) calc(${size.h} * var(--px, 1px))`,
    );
    expect(glyph).toContain(`width: calc(${size.w} * var(--px, 1px))`);
  });

  it("is as tall as a text key: a line plus 4 art px of border and padding", () => {
    expect(rule(".icon-key")).toContain("height: calc(1lh + 4 * var(--px, 1px))");
  });
});
