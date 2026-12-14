import { forwardRef, type ButtonHTMLAttributes } from "react";

import { PixelButton } from "./PixelButton";
import "./iconKey.css";

/** The icons of the `icons` sheet a key can show (the frame order is `ICON_FRAMES` in the art scripts). */
export type IconName = "play" | "pause" | "back";

export interface IconKeyProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children"> {
  icon: IconName;
  /** What the key does, in words: the accessible name, since the key shows no text. */
  label: string;
}

/**
 * A key that shows an icon of the `icons` sheet instead of a word, one line and its border and
 * padding tall like a text key. A `PixelButton`, so the bevel, the focus ring
 * and the keyboard behaviour are the same; the icon is drawn by `iconKey.css`
 * from the `icons` sheet.
 */
export const IconKey = forwardRef<HTMLButtonElement, IconKeyProps>(function IconKey(
  { icon, label, className, ...rest },
  ref,
) {
  return (
    <PixelButton
      ref={ref}
      aria-label={label}
      data-icon={icon}
      className={["icon-key", className].filter(Boolean).join(" ")}
      {...rest}
    >
      <span className="icon-key__glyph" aria-hidden="true" />
    </PixelButton>
  );
});
