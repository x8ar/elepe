// @vitest-environment node
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const sheet = (path: string) =>
  readFileSync(fileURLToPath(new URL(path, import.meta.url)), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const turntable = sheet("./turntable.css");
const iconKey = sheet("../../components/iconKey.css");

/** The declarations of the rule with exactly this selector, or "" when there is none. */
function rule(css: string, selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return css.match(new RegExp(`(?:^|\\})\\s*${escaped}\\s*\\{([^}]*)\\}`))?.[1] ?? "";
}

const toneOf = (declarations: string, property: string) =>
  declarations.match(new RegExp(`(?:^|[;\\s])${property}:\\s*var\\(--elepe-color-([a-z]+)\\)`))?.[1];

describe("the strip keys share one family and tone (G3 F22)", () => {
  it("a text key in the strip is the icon keys' tone: mist on shade", () => {
    const strip = rule(turntable, ".turntable__actions .pixel-button");

    expect(toneOf(strip, "background")).toBe("shade");
    expect(toneOf(strip, "color")).toBe("mist");
    expect(toneOf(rule(iconKey, ".icon-key"), "background")).toBe(toneOf(strip, "background"));
  });
});

describe("the keys on the sleeve back card belong to the card (G3 F22, F23)", () => {
  const KEY = ".panel.sleeve-back .pixel-button";

  it("is the card's own pair: ink on mist, not the sage keys of the dark panels", () => {
    expect(toneOf(rule(turntable, KEY), "background")).toBe("mist");
    expect(toneOf(rule(turntable, KEY), "color")).toBe("ink");
  });

  it("marks the side in use with the sage tone, a tone the card's keys do not otherwise have", () => {
    expect(toneOf(rule(turntable, `${KEY}[aria-current="true"]`), "background")).toBe("sage");
  });

  it("shows a key that cannot be pressed in the shade tone on the card, flat", () => {
    const off = rule(turntable, `${KEY}:disabled,\n${KEY}[aria-disabled="true"]`);

    expect(toneOf(off, "color")).toBe("shade");
    expect(toneOf(off, "background")).toBe("mist");
  });
});

describe("a track on the card has a hover tone (G3 F26)", () => {
  it("takes the sage tone under the pointer, ink text on it", () => {
    const hover = rule(turntable, ".sleeve-back .turntable__tracks button:hover");

    expect(toneOf(hover, "background")).toBe("sage");
  });
});

describe("the sleeve back's rows rest on the card (G3 F18)", () => {
  it("is one column, so the bottom region (pager or question, and Close) rests at the bottom whatever the list holds", () => {
    const card = rule(turntable, ".panel.sleeve-back");

    expect(card).toMatch(/display:\s*flex/);
    expect(card).toMatch(/flex-direction:\s*column/);
  });

  it("puts the Close key alone (the runout) at the bottom too", () => {
    expect(rule(turntable, ".sleeve-back > .turntable__keys")).toMatch(/margin-top:\s*auto/);
  });

  it("has no gap rule of its own for the pager region: the pager's is the rule", () => {
    expect(rule(turntable, ".sleeve-back .pager-region")).toBe("");
  });
});

describe("the display's second row uses one tone (G3 F24)", () => {
  it("the heading takes the row's tone, not a tone of its own", () => {
    expect(rule(turntable, ".turntable__heading")).not.toMatch(/color/);
  });

  it("the row is mist, as the text in it and the first row are", () => {
    expect(toneOf(rule(turntable, ".turntable__line"), "color")).toBe("mist");
    expect(toneOf(rule(turntable, ".turntable__title"), "color")).toBe("mist");
  });
});
