/**
 * The parts that the pages of the guide have and the others do not: the number of a step beside the heading, the slip
 * with a text to copy and the word that says it was copied. Presentational, like the gate that draws them.
 */
import { forwardRef } from "react";

import { STEP_COUNT } from "./screenFor";
import { COPIED, stepCount, stepSpoken } from "./setupTexts";

export interface PageHeadingProps {
  id: string;
  heading: string;
  step?: number;
}

/**
 * The heading of a page, which takes focus. A step's number is seen at the right and heard inside the heading, once.
 */
export const PageHeading = forwardRef<HTMLHeadingElement, PageHeadingProps>(function PageHeading(
  { id, heading, step },
  ref,
) {
  return (
    <div className="auth__head">
      <h2 id={id} className="auth__heading" ref={ref} tabIndex={-1}>
        {heading}
        {step && " "}
        {step && <span className="sr-only">{stepSpoken(step, STEP_COUNT)}</span>}
      </h2>
      {step && <span aria-hidden="true">{stepCount(step, STEP_COUNT)}</span>}
    </div>
  );
});

/** The text that a copy key writes, on the rows it is shown on, selectable by hand. */
export function CopySlip({ rows }: { rows: readonly string[] }) {
  return (
    <p className="auth__copy">
      {rows.map((row) => (
        <span key={row}>{row}</span>
      ))}
    </p>
  );
}

/** Says, politely, that the copy worked. */
export function CopiedNote({ copied }: { copied?: boolean }) {
  return <span role="status">{copied ? COPIED : null}</span>;
}
