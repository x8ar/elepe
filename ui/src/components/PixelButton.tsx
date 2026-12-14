import { forwardRef, type ButtonHTMLAttributes, type CSSProperties } from "react";

import { useTextMetrics } from "../features/window/TextMetricsContext";
import { keyWidth } from "../features/window/textMetrics";
import "./atoms.css";

export type PixelButtonProps = ButtonHTMLAttributes<HTMLButtonElement>;

/**
 * A button drawn as the raised bevel of the `bevel` sheet: a one-pixel ink
 * outline, a mist highlight on the top and left, a shade edge on the bottom
 * and right, a sage face. Pressed, the edges swap. A plain `button` otherwise:
 * every attribute, the ref and the keyboard behaviour are the browser's.
 *
 * A key that holds one plain word is at least a whole number of art pixels wide
 * (`--key-w`, from the advance tables), so its edges are on the device grid; a
 * key with anything else inside it is sized by what it holds.
 */
export const PixelButton = forwardRef<HTMLButtonElement, PixelButtonProps>(function PixelButton(
  { className, type = "button", style, children, ...rest },
  ref,
) {
  const { metrics } = useTextMetrics();
  const sized: CSSProperties | undefined =
    typeof children === "string" ? { ...style, "--key-w": keyWidth(children, metrics) } as CSSProperties : style;
  return (
    <button
      ref={ref}
      type={type}
      className={["pixel-button", className].filter(Boolean).join(" ")}
      style={sized}
      {...rest}
    >
      {children}
    </button>
  );
});
