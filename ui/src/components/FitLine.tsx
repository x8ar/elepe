import { useState } from "react";

import { Marquee, type MarqueeProps } from "./Marquee";
import "./errorText.css";
import "./marquee.css";

export type FitLineProps = Omit<MarqueeProps, "mode"> & {
  /**
   * `always` (display rows) moves the line whenever it overflows; `focus`
   * (history entries) shows an ellipsis at rest and moves it only while the
   * pointer is over it or it has focus.
   */
  mode: NonNullable<MarqueeProps["mode"]>;
  /** The text tells of an error: it blinks twice when it arrives (errorText.css). */
  error?: boolean;
};

/**
 * One row of text, `white-space: nowrap`, that never grows its box: what fits
 * is shown as it is and what does not is shown through the marquee. Every
 * single-line text on the device (display rows, history entries) is a `FitLine`.
 */
export function FitLine({ className, error = false, ...rest }: FitLineProps) {
  // The row stays the same element, so that focus stays on it: another error blinks by the other name of the blink.
  const [shown, setShown] = useState({ text: rest.text, error, again: false });
  if (shown.text !== rest.text || shown.error !== error) setShown({ text: rest.text, error, again: !shown.again });
  const blink = error && (shown.again ? "error-text error-text--again" : "error-text");
  return <Marquee className={["fit-line", blink, className].filter(Boolean).join(" ")} {...rest} />;
}
