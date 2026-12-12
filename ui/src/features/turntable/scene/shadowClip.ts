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
 * A clip path (even-odd, in fractions of `SHADOW_BOX`) that keeps everything
 * except the platter circle. The cut follows the art pixel grid, one row at a
 * time, exactly as the mockup leaves the shadow out of `platterCircle`, so no
 * edge pixel is ever half covered (a smooth circle would blend off-palette
 * tones at the platter's edge).
 */
export function shadowClipPath(): string {
  const { x, y, w, h } = SHADOW_BOX;
  let path = "M0 0H1V1H0Z";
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
