// @vitest-environment node
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { decodePng } from "../../scripts/art/png.mjs";

const read = (name: string) =>
  readFileSync(fileURLToPath(new URL(name, import.meta.url)), "utf8").replace(/\r\n/g, "\n");

const tokensCss = read("./tokens.css");

/** A style sheet without its comments. */
const css = (name: string) => read(name).replace(/\/\*[\s\S]*?\*\//g, "");

const baseCss = css("./base.css");

/** A `--elepe-color-*` token as `#rrggbb`. */
function colorToken(name: string): string {
  const match = new RegExp(`--elepe-color-${name}:\\s*(#[0-9a-f]{6});`, "i").exec(tokensCss);
  if (!match?.[1]) throw new Error(`token ${name} is missing`);
  return match[1];
}

/** WCAG 2.x relative luminance. */
function luminance(hex: string): number {
  const channels = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * (channels[0] ?? 0) + 0.7152 * (channels[1] ?? 0) + 0.0722 * (channels[2] ?? 0);
}

/** WCAG 2.x contrast ratio between two colours. */
function contrast(a: string, b: string): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return ((light ?? 0) + 0.05) / ((dark ?? 0) + 0.05);
}

const tone = (name: "ink" | "shade" | "sage" | "mist") => colorToken(name);

/** The pairs text may use, with the ratios the brand brief records. */
const TEXT_PAIRS = [
  ["mist", "ink", 12.4],
  ["mist", "shade", 5.8],
  ["ink", "sage", 5.5],
  ["ink", "mist", 12.4],
] as const;

describe("contrast helper", () => {
  it("is 21 for black on white and 1 for a colour on itself", () => {
    expect(contrast("#000000", "#ffffff")).toBeCloseTo(21, 5);
    expect(contrast("#4b5747", "#4b5747")).toBeCloseTo(1, 5);
  });
});

describe("Contrast scenario: every text pair is at least 4.5:1 (WCAG AA)", () => {
  it.each(TEXT_PAIRS)("%s on %s", (foreground, background, recorded) => {
    const ratio = contrast(tone(foreground), tone(background));

    expect(ratio).toBeGreaterThanOrEqual(4.5);
    // The brand brief records the ratio to one decimal.
    expect(ratio).toBeCloseTo(recorded, 1);
  });

  it.each([
    ["sage", "shade"],
    ["mist", "sage"],
    ["ink", "shade"],
  ] as const)("%s on %s is for shading only, never for text", (foreground, background) => {
    expect(contrast(tone(foreground), tone(background))).toBeLessThan(4.5);
  });
});

describe("palette base CSS", () => {
  it("puts mist text on an ink body", () => {
    expect(baseCss).toMatch(/body\s*\{[^}]*background:\s*var\(--elepe-color-ink\)/);
    expect(baseCss).toMatch(/body\s*\{[^}]*color:\s*var\(--elepe-color-mist\)/);
  });

  it("clears the page once the device is in it, and gives html and #root no background", () => {
    const clear = /\}\s*body:has\(\.device\)\s*\{([^}]*)\}/.exec(baseCss)?.[1] ?? "";
    expect(clear).toMatch(/background:\s*transparent;/);

    for (const [, selector = "", declarations = ""] of baseCss.matchAll(/([^{}]+)\{([^}]*)\}/g)) {
      if (/html|:root|#root/.test(selector)) expect(declarations, selector).not.toMatch(/background/);
    }
  });

  it("looks for the class the device has", () => {
    expect(read("../App.tsx")).toMatch(/<main[^>]*className="device"/);
  });

  it("gives the device an ink ground that leaves out the corner squares", () => {
    const device = /\.device\s*\{([^}]*)\}/.exec(css("./device.css"))?.[1] ?? "";
    const background = /background:([^;]*);/.exec(device)?.[1]?.replace(/\s+/g, " ").trim();
    const ink = "linear-gradient(var(--elepe-color-ink) 0 0)";
    const short = "calc(100% - 2 * var(--corner))";

    // One band stops short of the top and the bottom, the other of the left and the right.
    expect(background).toBe(
      `${ink} 0 var(--corner) / 100% ${short} no-repeat, ` +
        `${ink} var(--corner) 0 / ${short} 100% no-repeat`,
    );

    // The corner size, in art pixels, must hold every pixel of the chassis that is not opaque.
    const corner = Number(/--corner:\s*calc\((\d+) \* var\(--px/.exec(device)?.[1]);
    const { width, height, data } = decodePng(
      readFileSync(new URL("../assets/sprites/chassis.png", import.meta.url)),
    );
    const inCorner = (at: number) => {
      const [x, y] = [at % width, Math.floor(at / width)];
      return Math.min(x, width - 1 - x) < corner && Math.min(y, height - 1 - y) < corner;
    };
    const alpha = Array.from({ length: width * height }, (_, at) => data[at * 4 + 3] ?? 0);
    const clear = alpha.flatMap((value, at) => (value === 0 ? [at] : []));
    const outside = alpha.flatMap((value, at) => (value < 255 && !inCorner(at) ? [at] : []));

    expect(clear.length).toBeGreaterThan(0);
    expect(clear.every(inCorner)).toBe(true);
    expect(outside).toEqual([]);
  });

  it("draws the focus ring as a two-pixel mist and ink outline", () => {
    const ring = /:focus-visible\s*\{([^}]*)\}/.exec(baseCss)?.[1] ?? "";
    expect(ring).toMatch(/outline:\s*2px solid var\(--elepe-color-mist\)/);
    expect(ring).toMatch(/box-shadow:\s*0 0 0 2px var\(--elepe-color-ink\)/);
  });
});

describe("semantic colour tokens the screens already use", () => {
  it("resolve to palette tones, so text stays on an allowed pair", () => {
    const tones = new Set([tone("ink"), tone("shade"), tone("sage"), tone("mist")]);
    for (const name of [
      "background",
      "surface",
      "text",
      "text-muted",
      "border",
      "accent",
      "focus",
    ]) {
      expect(tones.has(colorToken(name).toLowerCase()), name).toBe(true);
    }
  });

  it("keep text and muted text legible on the background and on the surface", () => {
    for (const text of ["text", "text-muted"]) {
      for (const ground of ["background", "surface"]) {
        expect(
          contrast(colorToken(text), colorToken(ground)),
          `${text} on ${ground}`,
        ).toBeGreaterThanOrEqual(4.5);
      }
    }
  });
});
