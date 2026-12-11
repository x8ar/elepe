// @vitest-environment node
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const css = readFileSync(fileURLToPath(new URL("./turntable.css", import.meta.url)), "utf8").replace(
  /\/\*[\s\S]*?\*\//g,
  "",
);

/** The declarations of the rule with exactly this selector, or "" when there is none. */
function rule(selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return css.match(new RegExp(`(?:^|\\})\\s*${escaped}\\s*\\{([^}]*)\\}`))?.[1] ?? "";
}

/** The four tones, darkest first. */
const TONES = ["ink", "shade", "sage", "mist"];
const toneOf = (declarations: string, property: string) =>
  declarations.match(new RegExp(`${property}:\\s*var\\(--elepe-color-([a-z]+)\\)`))?.[1];

const BAR = ".turntable progress";
const TRACK = ".turntable progress::-webkit-progress-bar";
const FILLS = [".turntable progress::-webkit-progress-value", ".turntable progress::-moz-progress-bar"];

describe("the progress bar on the display", () => {
  it("uses only palette tones: no colour in the sheet is outside the four", () => {
    expect(css).not.toMatch(/#[0-9a-f]{3,8}\b/i);
    expect(css).not.toMatch(/\b(rgb|rgba|hsl|hsla|oklch|oklab)\(/i);
    expect(css).not.toMatch(/accent-color|-webkit-appearance:\s*progress-bar/i);
    for (const [, token] of css.matchAll(/var\(--elepe-color-([a-z-]+)\)/g)) {
      expect(TONES, token).toContain(token);
    }
  });

  it("drops the browser's own look and its accent colour", () => {
    expect(rule(BAR)).toMatch(/appearance:\s*none/);
    expect(rule(BAR)).toMatch(/border:\s*0/);
    expect(rule(BAR)).toMatch(/border-radius:\s*0/);
  });

  it("draws the track in the dark tone and the fill in the light one", () => {
    const track = toneOf(rule(TRACK), "background");
    expect(track).toBe("ink");
    for (const selector of FILLS) {
      const fill = toneOf(rule(selector), "background");
      expect(fill, selector).toBe("mist");
      expect(TONES.indexOf(fill!)).toBeGreaterThan(TONES.indexOf(track!));
    }
  });

  it("has whole-pixel height and square edges, track and fill alike", () => {
    expect(rule(BAR)).toMatch(/height:\s*calc\(4 \* var\(--px, 1px\)\)/);
    for (const selector of [TRACK, ...FILLS]) {
      expect(rule(selector), selector).toMatch(/border-radius:\s*0/);
      expect(rule(selector), selector).toMatch(/border:\s*0/);
    }
  });
});

describe("the sleeve back while the sleeve moves", () => {
  // The dialog is mounted from the first step so the keyboard and assistive
  // technology reach it at once, but the moving box is what the listener sees.
  const MOVING = '.sleeve-back[data-moving="true"]';

  it("is not drawn and takes no pointer, the flap being what is seen", () => {
    expect(rule(MOVING)).toMatch(/opacity:\s*0/);
    expect(rule(MOVING)).toMatch(/pointer-events:\s*none/);
  });

  it("is not hidden from the keyboard or assistive technology", () => {
    expect(rule(MOVING)).not.toBe("");
    expect(rule(MOVING)).not.toMatch(/display:\s*none|visibility:\s*hidden/);
  });
});
