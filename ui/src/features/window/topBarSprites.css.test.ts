// @vitest-environment node
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import manifest from "../../assets/sprites/manifest.json";

const css = readFileSync(fileURLToPath(new URL("./topBar.css", import.meta.url)), "utf8").replace(
  /\/\*[\s\S]*?\*\//g,
  "",
);

/** The declarations of the rule whose selector list contains exactly `selector`. */
function rule(selector: string): string {
  for (const match of css.matchAll(/([^{}]+)\{([^}]*)\}/g)) {
    const selectors = (match[1] ?? "").split(",").map((part) => part.trim());
    if (selectors.includes(selector)) return match[2] ?? "";
  }
  return "";
}

const frame = (selector: string) => /--frame:\s*(\d+)/.exec(rule(selector))?.[1];

describe("top bar buttons draw the titlebar sprites (task 5.44)", () => {
  it("takes every button from the titlebar sheet, pixelated, in whole art pixels", () => {
    const base = rule(".top-bar__button");
    expect(base).toMatch(/url\([^)]*sprites\/titlebar\.png["']?\)/);
    expect(base).toMatch(/image-rendering:\s*pixelated/);
    const { frame: size, count } = manifest.sheets.titlebar;
    expect(base).toContain(`background-size: calc(${count * size.w} * var(--px, 1px)) calc(${size.h} * var(--px, 1px))`);
    expect(base).toMatch(/background-position:\s*calc\(var\(--frame\) \* -9 \* var\(--px/);
  });

  it("uses the idle frame of each button", () => {
    expect(frame(".top-bar__button--minimize")).toBe("0");
    expect(frame(".top-bar__button--close")).toBe("2");
    expect(frame(".top-bar__button--pin")).toBe("4");
    expect(frame(".top-bar__button--settings")).toBe("7");
    expect(frame(".top-bar__button--update")).toBe("9");
    expect(frame(".top-bar__button--news")).toBe("11");
  });

  it("shows the pressed frame while a button is held down", () => {
    expect(frame(".top-bar__button--minimize:active")).toBe("1");
    expect(frame(".top-bar__button--close:active")).toBe("3");
    expect(frame(".top-bar__button--pin:active")).toBe("5");
    expect(frame(".top-bar__button--settings:active")).toBe("8");
    expect(frame(".top-bar__button--update:active")).toBe("10");
    expect(frame(".top-bar__button--news:active")).toBe("12");
  });

  it("shows the pin solid when it is on and the gear pressed while the panel is open", () => {
    expect(frame('.top-bar__button--pin[aria-pressed="true"]')).toBe("6");
    expect(frame('.top-bar__button--settings[aria-expanded="true"]')).toBe("8");
    expect(frame('.top-bar__button--update[aria-expanded="true"]')).toBe("10");
    expect(frame('.top-bar__button--news[aria-expanded="true"]')).toBe("12");
  });

  it("no longer draws the CSS stand-in glyphs", () => {
    expect(css).not.toMatch(/::before/);
    expect(css).not.toMatch(/linear-gradient/);
  });
});
