import { artScale, pixelRatio, watchScale, type ScaleSource } from "./artScale";

/** Geist Pixel Square is drawn on a 38-unit grid of a 1000-unit em. */
export const PIXEL_FONT_PX_PER_K = 1000 / 38;

/** The cap height of Geist Pixel, as a share of its em (722 / 1000, from the font's OS/2 table). */
const PIXEL_CAP_RATIO = 0.722;

/** The cap height of Atkinson Hyperlegible, as a share of its em (668 / 1000, from its OS/2 table). */
export const ACCESSIBLE_CAP_RATIO = 0.668;

/**
 * The tallest text area in `design/art/layout.json` (the title), in art pixels.
 * The root text size is capped against it; at scales 1 to 4 the cap never binds
 * because `k` is already limited to half the scale.
 */
export const TEXT_AREA_ART_HEIGHT = 10;

/** Cap height of the pixel face at k = 1, in device pixels: 19. */
const CAP_PER_K = Math.round(PIXEL_FONT_PX_PER_K * PIXEL_CAP_RATIO);

/**
 * How many art pixels a line of text at `fontSize` device px takes: the font
 * size over the scale, rounded up so a row never clips its glyphs. A tiny
 * tolerance keeps float noise on an exact whole number from adding a pixel.
 */
export function lineHeight(fontSize: number, scale: number): number {
  return Math.ceil(fontSize / scale - 1e-9);
}

/** How the text is sized at one art scale. Lengths are device pixels unless noted. */
export interface TextSize {
  /** The whole number of font-pixel steps: the pixel face is drawn at `k` times 1000 / 38 px. */
  k: number;
  /** Cap height of both faces, `19 k`. */
  capHeight: number;
  /** Font size of Geist Pixel Square, `(1000 / 38) k`. */
  fontSize: number;
  /** Font size at which Atkinson Hyperlegible has the same cap height. */
  accessibleFontSize: number;
  /** The line of the pixel face, in art pixels (`lineHeight`). */
  linePixel: number;
  /** The line of the accessible face, in art pixels. */
  lineAccessible: number;
}

/**
 * Text size rule T-B. Geist Pixel is set at `(1000 / 38) k` device px, where
 * `k = max(1, floor(9.5 N / 19))` at art scale `N`, so every glyph edge lands on
 * a whole device pixel and the `19 k` cap height fits a text area of about 9.5
 * art pixels. `k` is also capped so the cap height fits `areaHeight` (device
 * pixels). Atkinson Hyperlegible gets the same cap height.
 */
export function textSize(scale: number, areaHeight: number): TextSize {
  const fromScale = Number.isFinite(scale) ? Math.floor((9.5 * scale) / CAP_PER_K) : 1;
  const fromArea = Number.isFinite(areaHeight) ? Math.floor(areaHeight / CAP_PER_K) : 1;
  const k = Math.max(1, Math.min(fromScale, fromArea));
  const capHeight = CAP_PER_K * k;
  const fontSize = PIXEL_FONT_PX_PER_K * k;
  const accessibleFontSize = capHeight / ACCESSIBLE_CAP_RATIO;
  return {
    k,
    capHeight,
    fontSize,
    accessibleFontSize,
    linePixel: lineHeight(fontSize, scale),
    lineAccessible: lineHeight(accessibleFontSize, scale),
  };
}

/**
 * Keeps `--text-k`, `--text-cap` and `--text-size` on `root` equal to the text
 * size for the current window, now and on every resize. The style sheet turns
 * `--text-cap` into the Atkinson font size. `--text-line-pixel` and
 * `--text-line-accessible` (unitless, in art pixels) are the line of each face;
 * the style sheet multiplies the one in use by `--px` for `line-height`.
 * Follows resizes and changes of the pixel ratio (see `watchScale`).
 * Returns a function that stops following.
 */
export function trackTextSize(source: ScaleSource, root: HTMLElement): () => void {
  const update = () => {
    const scale = artScale(source.innerWidth, source.devicePixelRatio);
    const size = textSize(scale, TEXT_AREA_ART_HEIGHT * scale);
    // Sizes are device pixels; while the webview zoom is lost a CSS pixel is
    // `ratio` device pixels, so they are divided by it to stay whole.
    const ratio = pixelRatio(source.devicePixelRatio);
    root.style.setProperty("--text-k", String(size.k));
    root.style.setProperty("--text-cap", `${size.capHeight / ratio}px`);
    root.style.setProperty("--text-size", `${size.fontSize / ratio}px`);
    root.style.setProperty("--text-line-pixel", String(size.linePixel));
    root.style.setProperty("--text-line-accessible", String(size.lineAccessible));
  };
  update();
  return watchScale(source, update);
}
