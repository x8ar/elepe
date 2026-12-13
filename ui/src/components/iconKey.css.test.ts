// @vitest-environment node
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { CLEAR } from "../../scripts/art/draw.mjs";
import { BACK, GEAR, HISTORY, PAUSE, PLAY } from "../../scripts/art/sheets/glyphs.mjs";
import icons, { ICON_FRAMES } from "../../scripts/art/sheets/icons.mjs";
import manifest from "../assets/sprites/manifest.json";

const read = (name: string) =>
  readFileSync(fileURLToPath(new URL(name, import.meta.url)), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const css = read("./iconKey.css");
const atoms = read("./atoms.css");

/** The declarations of the rule whose selector is exactly `selector`. */
function rule(selector: string, source = css): string {
  for (const match of source.matchAll(/([^{}]+)\{([^}]*)\}/g)) {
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

describe("icon keys keep their width and their icons where they are", () => {
  // A key is its glyph box and the padding either side, inside a 1 art px border and a 1 art px ink ring.
  const border = 1;
  const ring = 1;
  const padding = Number(/padding:\s*0 calc\((\d+) \* var\(--px, 1px\)\)/.exec(rule(".icon-key"))?.[1]);
  const box = icons.frame().w;

  it("draws the glyph box as wide as the sheet's frames", () => {
    expect(rule(".icon-key__glyph")).toContain(`width: calc(${box} * var(--px, 1px))`);
  });

  it("the glyph box plus the key's horizontal padding is 13 art px, so the key keeps its 17 art px", () => {
    const key = rule(".pixel-button", atoms);
    expect(key).toContain("border: var(--px, 1px) solid");
    expect(key).toContain("box-shadow: 0 0 0 var(--px, 1px)");
    expect(box + 2 * padding).toBe(13);
    expect(box + 2 * padding + 2 * border + 2 * ring).toBe(17);
  });

  // How far the glyph's own first column lands from the key's left edge: the frame column of its
  // first lit pixel, less the glyph column of its first lit pixel, plus the padding, border and ring.
  const canvas = icons.draw();
  const glyphs: Record<string, string[]> = { play: PLAY, pause: PAUSE, back: BACK, history: HISTORY, settings: GEAR };
  const litColumns = (rows: string[]) =>
    Array.from({ length: rows[0]!.length }, (_, x) => x).filter((x) => rows.some((row) => row[x] === "#"));
  const edgeOffset = (name: string) => {
    const index = ICON_FRAMES.indexOf(name);
    const framed = Array.from({ length: box }, (_, x) => x).filter((x) =>
      Array.from({ length: canvas.height }, (_v, y) => canvas.px[y * canvas.width + index * box + x]).some(
        (tone) => tone !== CLEAR,
      ),
    );
    return ring + border + padding + Math.min(...framed) - Math.min(...litColumns(glyphs[name]!));
  };

  it("starts play, pause, history and settings 5 art px from the key's left edge, as they always have", () => {
    for (const name of ["play", "pause", "history", "settings"]) {
      expect(edgeOffset(name), name).toBe(5);
      expect(glyphs[name]![0]!.length, name).toBe(7);
    }
  });

  it("starts the 8-wide back arrow 4 art px from the left edge, so its spare column is on the right", () => {
    expect(edgeOffset("back")).toBe(4);
    expect(BACK[0]!.length).toBe(8);
    // 4 px of key before the arrow, 5 after it: the spare pixel is on the right.
    expect(17 - (edgeOffset("back") + BACK[0]!.length)).toBe(5);
  });
});
