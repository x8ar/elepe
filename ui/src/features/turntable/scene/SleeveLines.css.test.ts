// @vitest-environment node
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const read = (name: string) =>
  readFileSync(fileURLToPath(new URL(name, import.meta.url)), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const css = read("./sleeveLines.css");

/** The body of the rule with exactly this selector, or "" when there is none. */
const rule = (selector: string, sheet = css): string =>
  sheet.match(new RegExp(`(?:^|\\})\\s*${selector.replace(/[.[\]()="*^$+:]/g, "\\$&")}\\s*\\{([^}]*)\\}`))?.[1] ?? "";

const zOf = (selector: string, sheet: string) => rule(selector, read(sheet)).match(/z-index:\s*(\d+)/)?.[1];

describe("the style of the lines behind the sleeve back", () => {
  it("is not drawn without a level", () => {
    expect(rule(".sleeve-lines")).toMatch(/display:\s*none/);
    expect(rule(".sleeve-lines[data-level]")).toMatch(/display:\s*block/);
  });

  it("is shade through the mask of its level, one mask pixel to an art pixel", () => {
    expect(rule(".sleeve-lines")).toMatch(/background-color:\s*var\(--elepe-color-shade\)/);
    expect(rule(".sleeve-lines")).toMatch(/image-rendering:\s*pixelated/);
    expect(rule('.sleeve-lines[data-level="half"]')).toMatch(/mask-image:\s*var\(--lines-half\)/);
    expect(rule('.sleeve-lines[data-level="whole"]')).toMatch(/mask-image:\s*var\(--lines-whole\)/);
    expect(rule('.sleeve-lines[data-level="held"]')).toMatch(/mask-image:\s*var\(--lines-held\)/);
    expect(rule(".sleeve-lines[data-level]")).toMatch(/mask-size:\s*100% 100%/);
    expect(rule(".sleeve-lines[data-level]")).toMatch(/mask-repeat:\s*no-repeat/);
  });

  it("covers the dim's box, on the art grid", () => {
    const body = rule(".sleeve-lines");
    expect(body).toMatch(/position:\s*absolute/);
    expect(body).toMatch(/left:\s*0/);
    expect(body).toMatch(/top:\s*calc\(var\(--dither-top\) \* var\(--px, 1px\)\)/);
    expect(body).toMatch(/width:\s*calc\(var\(--art-w\) \* var\(--px, 1px\)\)/);
    expect(body).toMatch(/height:\s*calc\(\(var\(--art-h\) - var\(--dither-top\)\) \* var\(--px, 1px\)\)/);
  });

  it("takes no pointer", () => {
    expect(rule(".sleeve-lines")).toMatch(/pointer-events:\s*none/);
  });

  it("changes by steps only: no fade, no blend, no layer hint and no colour of its own", () => {
    expect(css).not.toMatch(/transition|animation|opacity|filter|blend|will-change/);
    expect(css).not.toMatch(/#[0-9a-f]{3,8}\b|rgb|hsl/i);
  });

  it("is at z-index 2: over the arm by document order, under the sleeve by document order, under every panel above", () => {
    expect(rule(".sleeve-lines")).toMatch(/z-index:\s*2/);
    // The same level: the arm, lever and light come earlier in the document, the flap and the back later.
    expect(zOf(".scene__over", "./scene.css")).toBe("2");
    expect(zOf(".sleeve-flap", "../turntable.css")).toBe("2");
    expect(zOf(".sleeve-back", "../turntable.css")).toBe("2");
    // Above: the panel stage, the trip and Settings.
    expect(zOf(".panel-stage", "./panelStage.css")).toBe("3");
    expect(zOf(".trip", "./tripOverlay.css")).toBe("4");
    expect(zOf(".settings", "../../window/settings.css")).toBe("5");
  });

  it("is over every layer of the deck that comes after it: none of them is lifted to its level", () => {
    // The display and the plate stack their own layers inside (`isolation`), so the counter is lined too.
    expect(rule(".display", read("../../../components/crt.css"))).toMatch(/isolation:\s*isolate/);
    expect(rule(".plate", read("../turntable.css"))).toMatch(/isolation:\s*isolate/);
    for (const [selector, sheet] of [
      [".turntable", "../turntable.css"],
      [".turntable__actions", "../turntable.css"],
      [".plate", "../turntable.css"],
      [".display", "../../../components/atoms.css"],
      [".scene", "./scene.css"],
    ] as const) {
      expect(rule(selector, read(sheet)), selector).not.toBe("");
      expect(zOf(selector, sheet), selector).toBeUndefined();
    }
  });
});
