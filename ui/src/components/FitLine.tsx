import { Marquee, type MarqueeProps } from "./Marquee";
import "./marquee.css";

export type FitLineProps = Omit<MarqueeProps, "mode"> & {
  /**
   * `always` (display rows) moves the line whenever it overflows; `focus`
   * (history entries) shows an ellipsis at rest and moves it only while the
   * pointer is over it or it has focus.
   */
  mode: NonNullable<MarqueeProps["mode"]>;
};

/**
 * One row of text, `white-space: nowrap`, that never grows its box: what fits
 * is shown as it is and what does not is shown through the marquee. Every
 * single-line text on the device (display rows, history entries) is a `FitLine`.
 */
export function FitLine({ className, ...rest }: FitLineProps) {
  return <Marquee className={["fit-line", className].filter(Boolean).join(" ")} {...rest} />;
}
