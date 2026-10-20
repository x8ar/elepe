import { forwardRef, type ButtonHTMLAttributes } from "react";

import "./atoms.css";

export type PixelButtonProps = ButtonHTMLAttributes<HTMLButtonElement>;

/**
 * A button drawn as the raised bevel of the `bevel` sheet: a one-pixel ink
 * outline, a mist highlight on the top and left, a shade edge on the bottom
 * and right, a sage face. Pressed, the edges swap. A plain `button` otherwise:
 * every attribute, the ref and the keyboard behaviour are the browser's.
 */
export const PixelButton = forwardRef<HTMLButtonElement, PixelButtonProps>(function PixelButton(
  { className, type = "button", ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      className={["pixel-button", className].filter(Boolean).join(" ")}
      {...rest}
    />
  );
});
