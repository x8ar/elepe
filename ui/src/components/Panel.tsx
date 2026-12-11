import type { ComponentProps } from "react";

import type { Rect } from "../features/turntable/scene/layout";
import { placed } from "./placed";
import "./atoms.css";

export interface PanelProps extends ComponentProps<"div"> {
  /** Where the panel sits, from `layout.json`; without it the panel flows in its parent. */
  rect?: Rect;
}

/**
 * A sunk panel: the `bevel` panel frame in the four tones. It never scrolls
 * (`overflow: hidden`): what it holds is counted to fit its box, and content
 * with more than a page is paged with device keys (`Pager`), so nothing in it
 * is ever out of reach.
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
