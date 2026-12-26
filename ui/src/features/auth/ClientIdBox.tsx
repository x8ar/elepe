import type { CSSProperties, KeyboardEvent, UIEvent } from "react";

import "./auth.css";
import { useTextMetrics } from "../window/TextMetricsContext";
import type { TextMetrics } from "../window/textMetrics";
import { PANEL_INNER_WIDTH } from "../shelf/crateLayout";

const HEX = [..."0123456789abcdefABCDEF"];
/** The digits of a Client ID in one row of the box: its 32 then take two. */
const ROW = 18;
/** The box's border and padding, left and right together, in art pixels. */
const CHROME = 6;
/** A box that would come this near the panel is the panel. */
const NEARLY_THE_PANEL = 150;

/**
 * The width of the box, in art pixels: `ROW` of the widest digit a Client ID can
 * hold. At 2x and 4x that is nearly the panel, so it is the panel; at 3x a box
 * as wide as the panel would hold the whole ID in one row.
 */
export function boxWidth(metrics: Pick<TextMetrics, "width">): number {
  const widest = Math.max(...HEX.map((digit) => metrics.width(digit)));
  const width = Math.ceil(ROW * widest) + CHROME;
  return width > NEARLY_THE_PANEL ? PANEL_INNER_WIDTH : width;
}

export interface ClientIdBoxProps {
  value: string;
  onChange: (value: string) => void;
  /** Enter was pressed in the box. */
  onConnect: () => void;
}

/** A longer text can push the inner position as the caret moves; nothing in the app scrolls. */
const toTheTop = (event: UIEvent<HTMLTextAreaElement>) => {
  event.currentTarget.scrollTop = 0;
};

/**
 * The box for the Client ID, two rows of it. A text area, so that it wraps by
 * itself with the native caret, paste, undo and selection. It has no
 * `maxlength`, which would cut a long paste into something that looks right:
 * the text is judged whole, in Rust, when the listener connects.
 */
export function ClientIdBox({ value, onChange, onConnect }: ClientIdBoxProps) {
  const { metrics } = useTextMetrics();
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
    event.preventDefault();
    onConnect();
  };
  return (
    <textarea
      className="auth__box"
      style={{ "--box-w": boxWidth(metrics) } as CSSProperties}
      aria-label="Client ID"
      rows={2}
      spellCheck={false}
      autoCapitalize="off"
      autoComplete="off"
      autoCorrect="off"
      value={value}
      onChange={(event) => onChange(event.target.value)}
      onScroll={toTheTop}
      onKeyDown={onKeyDown}
    />
  );
}
