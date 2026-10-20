import type { HTMLAttributes } from "react";

import type { Rect } from "../features/turntable/scene/layout";
import { placed } from "./placed";
import "./atoms.css";

export interface PanelProps extends HTMLAttributes<HTMLDivElement> {
  /** Where the panel sits, from `layout.json`; without it the panel flows in its parent. */
  rect?: Rect;
}

/**
 * A sunk panel: the `bevel` panel frame in the four tones. Content that is
 * longer than the panel scrolls inside it, with a pixel scrollbar.
 */
export function Panel({ rect, className, style, ...rest }: PanelProps) {
  return (
    <div
      className={["panel", rect ? "placed" : "", className].filter(Boolean).join(" ")}
      style={{ ...(rect ? placed(rect) : null), ...style }}
      {...rest}
    />
  );
}
