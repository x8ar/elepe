// The four-tone palette (design/brief/brand.md section 4), read from the
// design tokens so CSS and art share one colour source.
import { readFileSync } from "node:fs";

/** Tone names, darkest to lightest. The order is the tone index everywhere. */
export const TONE_NAMES = ["ink", "shade", "sage", "mist"];

const TOKENS = new URL("../../../design/tokens/tokens.json", import.meta.url);
const HEX = /^#[0-9a-f]{6}$/i;

/** Builds `[{ name, hex, rgb }]` (darkest first) from a tokens tree. */
export function paletteFromTokens(tree) {
  return TONE_NAMES.map((name) => {
    const hex = tree.color?.[name]?.$value;
    if (typeof hex !== "string" || !HEX.test(hex)) {
      throw new Error(`palette: color.${name} must be a #rrggbb value, got ${String(hex)}`);
    }
    const rgb = [1, 3, 5].map((start) => parseInt(hex.slice(start, start + 2), 16));
    return { name, hex: hex.toLowerCase(), rgb };
  });
}

/** The palette of the repository's `design/tokens/tokens.json`. */
export const loadPalette = () => paletteFromTokens(JSON.parse(readFileSync(TOKENS, "utf8")));

/**
 * Lists every pixel that breaks the palette rule: opaque pixels must be one
 * of the tones, and the only other value allowed is full transparency.
 */
export function findViolations({ width, height, data }, palette) {
  const violations = [];
  for (let i = 0; i < width * height; i++) {
    const [r, g, b, a] = data.subarray(i * 4, i * 4 + 4);
    if (a === 0) continue;
    const x = i % width;
    const y = Math.floor(i / width);
    if (a !== 255) {
      violations.push({ x, y, reason: "semi-transparent" });
    } else if (!palette.some(({ rgb }) => rgb[0] === r && rgb[1] === g && rgb[2] === b)) {
      violations.push({ x, y, reason: "off-palette" });
    }
  }
  return violations;
}

const luma = (r, g, b) => 0.299 * r + 0.587 * g + 0.114 * b;

/** Index of the tone closest in brightness (Rec. 601 luma), not in hue. */
export function snapTone(r, g, b, palette) {
  const target = luma(r, g, b);
  let best = 0;
  palette.forEach(({ rgb }, index) => {
    const current = Math.abs(luma(...rgb) - target);
    if (current < Math.abs(luma(...palette[best].rgb) - target)) best = index;
  });
  return best;
}
