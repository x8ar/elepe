import type { CSSProperties, ReactNode } from "react";

import type { Rect } from "./layout";
import { sheet, type SheetName } from "./sprites";

export interface LayerProps {
  /** Names the layer (`data-layer`); omitted for a layer nested in another. */
  layer?: string;
  /** Where it sits, in whole art pixels. */
  rect: Rect;
  /** The sprite sheet it draws from, if it is a sprite. */
  sheet?: SheetName;
  /** The frame to start on; animated layers are then written by the scene. */
  frame?: number;
  className?: string;
  style?: CSSProperties;
  /** Marks a layer that sits outside the scene's own `aria-hidden` tree as decorative. */
  "aria-hidden"?: boolean;
  children?: ReactNode;
}

/**
 * One positioned, decorative scene layer. All geometry travels as unitless
 * custom properties in art pixels (`--x`, `--y`, `--w`, `--h`, `--frame`);
 * `scene.css` multiplies them by `--px`, so nothing is ever fractional and the
 * scene can move a layer by writing one property, without rendering again.
 */
export function Layer({
  layer,
  rect,
  sheet: name,
  frame,
  className,
  style,
  children,
  "aria-hidden": hidden,
}: LayerProps) {
  const art = name ? sheet(name) : null;
  const vars: Record<string, string | number> = { "--x": rect.x, "--y": rect.y };
  vars["--w"] = rect.w;
  vars["--h"] = rect.h;
  if (art) {
    vars["--fw"] = art.frame.w;
    vars["--fh"] = art.frame.h;
    vars["--count"] = art.count;
  }
  if (frame !== undefined) vars["--frame"] = frame;

  return (
    <div
      data-layer={layer}
      aria-hidden={hidden}
      className={["scene__layer", art ? "scene__sprite" : "", className].filter(Boolean).join(" ")}
      style={{ ...vars, ...(art ? { backgroundImage: `url(${art.url})` } : null), ...style } as CSSProperties}
    >
      {children}
    </div>
  );
}
