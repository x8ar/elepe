import type { KeyboardEvent, ReactNode } from "react";

import { PixelButton } from "./PixelButton";
import "./pager.css";

export interface PagerProps {
  /** The page shown, from 0. */
  index: number;
  /** How many pages there are. */
  count: number;
  onChange: (index: number) => void;
  /** The paged content: Page Up and Page Down work anywhere inside it. */
  children?: ReactNode;
}

/**
 * The paging keys and "Page N of M" under the content they page. The keys are
 * `<` and `>`, named "Previous page" and "Next page"; at either end a key is
 * `aria-disabled` and keeps keyboard focus, as the crate's keys do. Page Up and
 * Page Down change the page from anywhere inside the region. The position is
 * one polite, atomic status that keeps its place in the page, so it is
 * announced when the page changes and not when the view first appears.
 */
export function Pager({ index, count, onChange, children }: PagerProps) {
  const last = Math.max(0, count - 1);
  const go = (target: number) => {
    const next = Math.min(last, Math.max(0, target));
    if (next !== index) onChange(next);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "PageDown" && event.key !== "PageUp") return;
    event.preventDefault();
    go(event.key === "PageDown" ? index + 1 : index - 1);
  };

  return (
    <div className="pager-region" onKeyDown={onKeyDown}>
      {children}
      <div className="pager">
        <PixelButton aria-label="Previous page" aria-disabled={index <= 0} onClick={() => go(index - 1)}>
          &lt;
        </PixelButton>
        <p className="pager__status" aria-live="polite" aria-atomic="true">
          {`Page ${index + 1} of ${Math.max(1, count)}`}
        </p>
        <PixelButton aria-label="Next page" aria-disabled={index >= last} onClick={() => go(index + 1)}>
          &gt;
        </PixelButton>
      </div>
    </div>
  );
}
