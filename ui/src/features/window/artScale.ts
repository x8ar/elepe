/** Width of the art grid, in art pixels (`design/art/layout.json`). */
export const ART_WIDTH = 200;

/**
 * How far from 1 a `devicePixelRatio` can be and still count as 1. With the
 * webview zoom applied the ratio is the OS scale times the zoom, which is 1 up
 * to float noise.
 */
const RATIO_TOLERANCE = 0.01;

/**
 * The device pixels in one CSS pixel. The shell cancels the OS scaling with the
 * webview zoom, so this is 1; it is the OS scale (1.25, 1.5) only while the
 * zoom is lost (G3 finding F31). A ratio that cannot be right reads as 1.
 */
export function pixelRatio(devicePixelRatio: number | undefined): number {
  const usable =
    devicePixelRatio !== undefined && Number.isFinite(devicePixelRatio) && devicePixelRatio > 0;
  if (!usable) return 1;
  return Math.abs(devicePixelRatio - 1) < RATIO_TOLERANCE ? 1 : devicePixelRatio;
}

/**
 * How many device pixels one art pixel covers, read from the window width.
 * The shell sizes the window to `200 N x 300 N` and cancels the OS scaling
 * with the webview zoom, so the width in CSS pixels is `200 N`. The CSS
 * viewport can be a pixel wider than the client (fractional OS scaling), so
 * the width is floored, never rounded or compared exactly.
 *
 * With the zoom lost the page reads `200 N / ratio` CSS pixels at a ratio such
 * as 1.25, a width that is already rounded to a whole CSS pixel, so the device
 * width `innerWidth * ratio` is rounded to the nearest whole `N` instead.
 */
export function artScale(innerWidth: number, devicePixelRatio?: number): number {
  const ratio = pixelRatio(devicePixelRatio);
  const scale =
    ratio === 1 ? Math.floor(innerWidth / ART_WIDTH) : Math.round((innerWidth * ratio) / ART_WIDTH);
  return Number.isFinite(scale) ? Math.max(1, scale) : 1;
}

/**
 * One art pixel in CSS pixels at art scale `scale`: `scale` while the zoom is
 * applied, `scale / ratio` while it is lost, so it is always `scale` whole
 * device pixels.
 */
export function artPixel(scale: number, devicePixelRatio?: number): number {
  return scale / pixelRatio(devicePixelRatio);
}

/** What `matchMedia` answers, as far as the ratio watcher needs it. */
export interface RatioQuery {
  addEventListener(type: "change", listener: () => void): void;
  removeEventListener(type: "change", listener: () => void): void;
}

/** The parts of `window` that the scale trackers use. */
export interface ScaleSource {
  readonly innerWidth: number;
  /** Absent in a source that never has a ratio other than 1. */
  readonly devicePixelRatio?: number;
  addEventListener(type: "resize", listener: () => void): void;
  removeEventListener(type: "resize", listener: () => void): void;
  /** Used to hear a change of the ratio that comes with no resize. */
  matchMedia?(query: string): RatioQuery;
}

/**
 * Calls `listener` whenever the window is resized or its `devicePixelRatio`
 * changes (the zoom is lost, or the window moves to another monitor). A media
 * query for the current ratio changes when the ratio leaves it, so it is armed
 * again at the new ratio each time. Returns a function that stops listening.
 */
export function watchScale(source: ScaleSource, listener: () => void): () => void {
  source.addEventListener("resize", listener);
  let query: RatioQuery | undefined;
  const onChange = () => {
    query?.removeEventListener("change", onChange);
    arm();
    listener();
  };
  const arm = () => {
    query = source.matchMedia?.(`(resolution: ${source.devicePixelRatio ?? 1}dppx)`);
    if (typeof query?.addEventListener === "function") query.addEventListener("change", onChange);
  };
  arm();
  return () => {
    source.removeEventListener("resize", listener);
    if (typeof query?.removeEventListener === "function") {
      query.removeEventListener("change", onChange);
    }
  };
}

/**
 * Keeps `--px` on `root` equal to one art pixel in CSS pixels (for example
 * `3px`), now and whenever the window is resized or its ratio changes. Layout
 * is written in multiples of `--px`. While the webview zoom is lost `--px` is
 * `N / ratio` (`2.4px` at 3x and 125%), still `N` whole device pixels.
 * Returns a function that stops following.
 */
export function trackArtScale(source: ScaleSource, root: HTMLElement): () => void {
  const update = () => {
    const scale = artScale(source.innerWidth, source.devicePixelRatio);
    root.style.setProperty("--px", `${artPixel(scale, source.devicePixelRatio)}px`);
  };
  update();
  return watchScale(source, update);
}
