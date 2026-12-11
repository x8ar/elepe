import type { HTMLAttributes } from "react";

import { layers } from "../features/turntable/scene/layout";
import { placed } from "./placed";
import "./atoms.css";
import "./crt.css";

/**
 * The display: the shade glass behind the live text, on the `display` rectangle
 * of `layout.json`. The text sits in `.display__body`, above the glass; the CRT
 * lines (`.display__crt`, `crt.css`) are a layer between the two.
 */
export function Display({ className, style, children, ...rest }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={["display", "placed", className].filter(Boolean).join(" ")}
      style={{ ...placed(layers.display), ...style }}
      {...rest}
    >
      <div className="display__crt" aria-hidden="true" />
      <div className="display__body">{children}</div>
    </div>
  );
}
