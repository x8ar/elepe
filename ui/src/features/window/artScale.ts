/** Width of the art grid, in art pixels (`design/art/layout.json`). */
export const ART_WIDTH = 200;

/**
 * How many device pixels one art pixel covers, read from the window width.
 * The shell sizes the window to `200 N x 300 N` and cancels the OS scaling
 * with the webview zoom, so the width in CSS pixels is `200 N`. The CSS
 * viewport can be a pixel wider than the client (fractional OS scaling), so
 * the width is floored, never rounded or compared exactly.
 */
export function artScale(innerWidth: number): number {
  const scale = Math.floor(innerWidth / ART_WIDTH);
  return Number.isFinite(scale) ? Math.max(1, scale) : 1;
}

/** The parts of `window` that `trackArtScale` uses. */
export interface ScaleSource {
  readonly innerWidth: number;
  addEventListener(type: "resize", listener: () => void): void;
  removeEventListener(type: "resize", listener: () => void): void;
}

/**
 * Keeps `--px` on `root` equal to one art pixel in CSS pixels (for example
 * `3px`), now and whenever the window is resized. Layout is written in
 * multiples of `--px`. Returns a function that stops following.
 */
export function trackArtScale(source: ScaleSource, root: HTMLElement): () => void {
  const update = () => root.style.setProperty("--px", `${artScale(source.innerWidth)}px`);
  update();
  source.addEventListener("resize", update);
  return () => source.removeEventListener("resize", update);
}
