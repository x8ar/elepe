import type { KeyboardEvent, ReactNode } from "react";

import { PixelButton } from "./PixelButton";
import "./pager.css";

/** What a footer function places: the paging keys and the position, built by the pager. */
export interface PagerParts {
  /** The `<` key, or `null` when there is one page and so nothing to turn to. */
  previous: ReactNode;
  /** The `>` key, or `null` when there is one page. */
  next: ReactNode;
  /** The position, "Page N of M": one polite, atomic status, spoken and never drawn. */
  status: ReactNode;
}

export interface PagerProps {
  /** The page shown, from 0. */
  index: number;
  /** How many pages there are. */
  count: number;
  onChange: (index: number) => void;
  /** The paged content: Page Up and Page Down work anywhere inside it. */
  children?: ReactNode;
  /** What is paged, for the key names and the position: "page" (the default) or "sides". */
  noun?: string;
  /**
   * Puts the position on a line of its own above one row of keys, a line and a
   * gap and a key tall, instead of between the two keys.
   */
  stacked?: boolean;
  /**
   * Puts the keys on either side of the content in one row, with the position
   * only spoken (`sr-only`), for a paged row of keys that has no row to spare.
   */
  inline?: boolean;
  /** A key that joins the row of paging keys (the sleeve back's Close). */
  extra?: ReactNode;
  /**
   * Replaces the paging row while given (a question to answer), in the room the
   * row takes. A node turns Page Up and Page Down off. A function is a slot: it
   * receives the paging keys and the spoken position and places them itself, in
   * its own row of keys, and Page Up and Page Down stay on.
   */
  footer?: ReactNode | ((parts: PagerParts) => ReactNode);
}

/**
 * The paging keys and "Page N of M" under the content they page. The keys are
 * `<` and `>`, named "Previous page" and "Next page"; at either end a key is
 * `aria-disabled` and keeps keyboard focus, as the crate's keys do. Page Up and
 * Page Down change the page from anywhere inside the region. A single page has no
 * keys to show (a disabled pair under "Page 1 of 1" turns to nothing): only its
 * position, and the extra key if one is given. The row rests on the bottom of the
 * region, with a gap of air above it. The position is
 * one polite, atomic status that keeps its place in the page, so it is
 * announced when the page changes and not when the view first appears. A
 * `footer` function is a slot: the pager builds the keys and the spoken position
 * and the footer lays them out in its own row (the side question's key row).
 */
export function Pager({
  index,
  count,
  onChange,
  children,
  noun = "page",
  stacked = false,
  inline = false,
  extra,
  footer,
}: PagerProps) {
  const last = Math.max(0, count - 1);
  // One page has nothing to turn to: it shows its position and no keys (G3 F18).
  const single = last === 0;
  const go = (target: number) => {
    const next = Math.min(last, Math.max(0, target));
    if (next !== index) onChange(next);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if ((footer && typeof footer !== "function") || (event.key !== "PageDown" && event.key !== "PageUp")) return;
    event.preventDefault();
    go(event.key === "PageDown" ? index + 1 : index - 1);
  };

  const position = `${noun.charAt(0).toUpperCase()}${noun.slice(1)} ${index + 1} of ${Math.max(1, count)}`;
  const spoken = (
    <p className="sr-only" aria-live="polite" aria-atomic="true">
      {position}
    </p>
  );
  const status = inline ? (
    spoken
  ) : (
    <p className="pager__status" aria-live="polite" aria-atomic="true">
      {position}
    </p>
  );
  const previous = single ? null : (
    <PixelButton aria-label={`Previous ${noun}`} aria-disabled={index <= 0} onClick={() => go(index - 1)}>
      &lt;
    </PixelButton>
  );
  const next = single ? null : (
    <PixelButton aria-label={`Next ${noun}`} aria-disabled={index >= last} onClick={() => go(index + 1)}>
      &gt;
    </PixelButton>
  );

  if (inline) {
    return (
      <div className="pager-region" onKeyDown={onKeyDown}>
        <div className="pager pager--inline">
          {previous}
          {children}
          {next}
        </div>
        {status}
      </div>
    );
  }

  return (
    <div className="pager-region" onKeyDown={onKeyDown}>
      {children}
      {(typeof footer === "function" ? footer({ previous, next, status: spoken }) : footer) ??
        (stacked ? (
          <div className="pager pager--stacked">
            {status}
            <div className="pager__keys">
              {previous}
              {next}
              {extra}
            </div>
          </div>
        ) : (
          <div className="pager">
            {previous}
            {status}
            {next}
            {extra}
          </div>
        ))}
    </div>
  );
}
