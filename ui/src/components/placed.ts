import type { CSSProperties } from "react";

import type { Rect } from "../features/turntable/scene/layout";
import "./atoms.css";

/**
 * A layout rectangle as unitless custom properties in art pixels. `atoms.css`
 * (`.placed`) multiplies them by `--px`, so a box always lands on whole device
 * pixels and its numbers come from `design/art/layout.json`, never from CSS.
 */
export function placed(rect: Rect): CSSProperties {
  return { "--x": rect.x, "--y": rect.y, "--w": rect.w, "--h": rect.h } as CSSProperties;
}
