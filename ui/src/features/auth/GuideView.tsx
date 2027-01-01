/**
 * The parts that the pages of the guide and of the help have and the others do not: the number of a step beside the heading, the slip
 * with a text to copy and the word that says it was copied. Presentational, like the gate that draws them.
 */
import { forwardRef } from "react";

import { STEP_COUNT } from "./screenFor";
import { COPIED, stepCount, stepSpoken } from "./setupTexts";

export interface PageHeadingProps {
  id: string;
  heading: string;
  /** The heading ends in the name of the app, and the logo shows in its place. */
  logo?: boolean;
  step?: number;
  /** How many steps there are: the five of the guide, or the pages of help. */
  of?: number;
}

/** The art rows that a heading with the logo takes: the logo is 24 tall, and 4 of them go into the air around it. */
export const LOGO_ROWS = 20;

const NAME = "Elepé";

/**
 * The heading of a page, which takes focus. A step's number is seen at the right and heard inside the heading, once. The logo
 * is seen and the name it stands for is heard.
 */
export const PageHeading = forwardRef<HTMLHeadingElement, PageHeadingProps>(function PageHeading(
  { id, heading, logo, step, of = STEP_COUNT },
  ref,
) {
  return (
    <div className="auth__head">
      <h2 id={id} className="auth__heading" ref={ref} tabIndex={-1}>
        {logo ? heading.slice(0, -NAME.length) : heading}
        {logo && <span className="sr-only">{NAME}</span>}
        {logo && <span className="auth__logo" aria-hidden="true" />}
        {step && " "}
        {step && <span className="sr-only">{stepSpoken(step, of)}</span>}
      </h2>
      {step && <span aria-hidden="true">{stepCount(step, of)}</span>}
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
