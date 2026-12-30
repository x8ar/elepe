import "./errorText.css";

/**
 * The text of an error, inside the element that says it: it blinks twice when it
 * arrives, so that a failure is told from any other text, and then stays.
 * Another text is a new element, so it blinks too. A text on one line is a
 * `FitLine` with `error`.
 */
export function ErrorText({ children }: { children: string }) {
  return (
    <span key={children} className="error-text">
      {children}
    </span>
  );
}
