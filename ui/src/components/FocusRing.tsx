import type { HTMLAttributes } from "react";

import type { Rect } from "../features/turntable/scene/layout";
import { placed } from "./placed";
import "./atoms.css";

export interface FocusRingProps extends HTMLAttributes<HTMLSpanElement> {
  /** Where the ring's box sits, from `layout.json`; without it the box flows. */
  rect?: Rect;
}

/**
 * Draws the keyboard focus of the control inside it as two art pixels, `mist`
 * then `ink`, so it reads on every tone of the palette. It only wraps: the
 * control keeps its own focus, role and tab stop.
 */
export function FocusRing({ rect, className, style, ...rest }: FocusRingProps) {
  return (
    <span
      className={["focus-ring", rect ? "placed" : "", className].filter(Boolean).join(" ")}
      style={{ ...(rect ? placed(rect) : null), ...style }}
      {...rest}
    />
  );
}
