import { anchors, onPlatter, type Rect } from "./layout";
import { sheet } from "./sprites";

const shadow = sheet("arm-shadow");

/**
 * The box the shadow layer clips in, in art pixels: a shadow frame anchored on
 * the arm pivot. The frame is the arm's plus the 2 px overhang of the swept
 * offset (B2, G3), so the shadow is drawn with no offset of its own.
 */
export const SHADOW_BOX: Rect = {
  x: anchors.armPivot.x - shadow.anchor.x,
  y: anchors.armPivot.y - shadow.anchor.y,
  w: shadow.frame.w,
  h: shadow.frame.h,
};

const unit = (value: number, of: number) => Number((value / of).toFixed(6));

/**
 * The platter circle as one rectangle per art pixel row of `SHADOW_BOX` (in
 * fractions of the box). It follows the art pixel grid exactly as the mockup's
 * `onPlatter` does, so no edge pixel is ever half covered (a smooth circle
 * would blend off-palette tones at the platter's edge).
 */
function platterRows(): string {
  const { x, y, w, h } = SHADOW_BOX;
  let path = "";
  for (let row = 0; row < h; row++) {
    let first = -1;
    let last = -1;
    for (let col = 0; col < w; col++) {
      if (!onPlatter(x + col, y + row)) continue;
      if (first < 0) first = col;
      last = col;
    }
    if (first < 0) continue;
    const [left, right] = [unit(first, w), unit(last + 1, w)];
    const [top, bottom] = [unit(row, h), unit(row + 1, h)];
    path += `M${left} ${top}H${right}V${bottom}H${left}Z`;
  }
  return path;
}

/**
 * The clip of the shade shadow, the one that falls on the chassis (even-odd, in
 * fractions of `SHADOW_BOX`): everything except the platter circle.
 */
export function shadowClipPath(): string {
  return `M0 0H1V1H0Z${platterRows()}`;
}

/**
 * The clip of the ink shadow, the one that falls on the platter: the platter
 * circle only, so it is the complement of `shadowClipPath` and every pixel of
 * the box is drawn by exactly one of the two (G3 5.60e: a shadow is one tone
 * darker than what it falls on).
 */
export function inkShadowClipPath(): string {
  return platterRows();
}
