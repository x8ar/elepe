import type { HTMLAttributes } from "react";

import { Layer } from "../features/turntable/scene/Layer";
import { layers } from "../features/turntable/scene/layout";
import { placed } from "./placed";
import "./atoms.css";
import "./crt.css";

/**
 * The display, on the `display` rectangle of `layout.json`: the shade glass (the
 * element's own background, inset 1 art px at the top and left and 2 at the
 * bottom and right so that the chassis bezel shows round it), then, back to
 * front, the CRT lines (`.display__crt`, `crt.css`), the frame glints (the
 * `display-frame` sprite) and the live text in `.display__body`. The CRT never
 * covers the glints and nothing covers the text (G3 P5).
 */
export function Display({ className, style, children, ...rest }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={["display", "placed", className].filter(Boolean).join(" ")}
      style={{ ...placed(layers.display), ...style }}
      {...rest}
    >
      <div className="display__crt" aria-hidden="true" />
      <Layer
        layer="display-frame"
        sheet="display-frame"
        rect={{ x: 0, y: 0, w: layers.display.w, h: layers.display.h }}
        frame={0}
        className="display__frame"
        aria-hidden
      />
      <div className="display__body">{children}</div>
    </div>
  );
}
