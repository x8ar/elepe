// @vitest-environment node
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const css = readFileSync(fileURLToPath(new URL("./settings.css", import.meta.url)), "utf8");
const topBar = readFileSync(fileURLToPath(new URL("./topBar.css", import.meta.url)), "utf8");
const trip = readFileSync(fileURLToPath(new URL("../turntable/scene/tripOverlay.css", import.meta.url)), "utf8");
const stage = readFileSync(fileURLToPath(new URL("../turntable/scene/panelStage.css", import.meta.url)), "utf8");

const rule = (selector: string) =>
  css.match(new RegExp(`${selector.replace(/[.[\]]/g, "\\$&")}\\s*\\{([^}]*)\\}`))?.[1] ?? "";

describe("settings style sheet", () => {
  it("draws the panel above the top bar and the scene, in a column with the layout's 2 art px gap", () => {
    const zIndex = Number(rule(".settings").match(/z-index:\s*(\d+)/)?.[1]);
    const barIndex = Number(topBar.match(/\.top-bar\s*\{[^}]*z-index:\s*(\d+)/)?.[1]);

    expect(zIndex).toBeGreaterThan(Math.max(barIndex, 2));
    expect(rule(".settings")).toMatch(/flex-direction:\s*column/);
    expect(rule(".settings")).toMatch(/gap:\s*calc\(2 \* var\(--px, 1px\)\)/);
  });

  it("(R3-8) is above the trip overlay's dither and the dissolving shelf: z 5 over the overlay's 4 and the stage's 3, so no dithered or dissolved pixel lies over its box", () => {
    const zOf = (sheet: string, selector: string) =>
      Number(sheet.match(new RegExp(`${selector.replace(/[.]/g, "\\.")}\\s*\\{[^}]*z-index:\\s*(\\d+)`))?.[1]);

    expect(zOf(trip, ".trip")).toBe(4);
    expect(zOf(stage, ".panel-stage")).toBe(3);
    expect(rule(".settings")).toMatch(/z-index:\s*5/);
    expect(zOf(css, ".settings")).toBeGreaterThan(Math.max(zOf(trip, ".trip"), zOf(stage, ".panel-stage")));
  });

  it("has the mist right and bottom edges of a full-height panel, with or without a record, as `.device__panel` does", () => {
    const panel = css.match(/\.panel\.settings\s*\{([^}]*)\}/)?.[1] ?? "";

    // ink top and left, mist right and bottom: the default sage edge would vanish on the chassis
    expect(panel).toMatch(
      /border-color:\s*var\(--elepe-color-ink\)\s+var\(--elepe-color-mist\)\s+var\(--elepe-color-mist\)\s+var\(--elepe-color-ink\)/,
    );
    expect(css).not.toContain("settings--over-shelf");
  });

  it("sets its own heading and text, because it sits outside the device's text rules", () => {
    const text = css.match(/\.settings h2,\s*\.settings p\s*\{([^}]*)\}/)?.[1] ?? "";

    expect(text).toMatch(/margin:\s*0/);
    expect(text).toMatch(/font-size:\s*inherit/);
    expect(text).toMatch(/font-weight:\s*normal/);
    expect(css).toMatch(/\.settings h2:focus\s*\{[^}]*outline:\s*none/);
  });

  it("rests the log key, its failure row and Close on the bottom of the panel: all the spare room is above the log key", () => {
    expect(rule(".settings .settings__log-key")).toMatch(/margin-top:\s*auto/);
    // a second auto margin would take half of the spare room and part the key from Close
    expect(css.match(/:\s*auto\b/g)).toHaveLength(1);
  });

  it("keeps the failure line of the log key one line high while it is empty, so that showing it moves nothing", () => {
    expect(rule(".settings__failure")).toMatch(/min-height:\s*1lh/);
  });

  it("only a switch that is on and the Updates row with an offer are lit: no rule lights the size key", () => {
    const rules = css.replace(/\/\*[\s\S]*?\*\//g, "");
    const lit = [...rules.matchAll(/([^{}]+)\{([^}]*background:\s*var\(--elepe-color-mist\)[^}]*)\}/g)];

    expect(lit.map(([, selector]) => selector?.trim())).toEqual([
      '.settings__toggle[aria-checked="true"]',
      ".settings__toggle--new",
    ]);
  });

  it("turns an On toggle to the light tone", () => {
    expect(rule('.settings__toggle[aria-checked="true"]')).toMatch(
      /background:\s*var\(--elepe-color-mist\)/,
    );
  });
});
