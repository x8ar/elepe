import { useCallback, useEffect, useRef, useState } from "react";

/** How long the lift-first hint stays in row 2 (R2-D7), with or without reduced motion. */
export const HINT_MS = 3000;

/**
 * A line that shows for `ms` and then clears itself. `show(text)` shows it and
 * restarts the countdown, `clear()` removes it at once, and unmounting cancels the
 * countdown. It is a notice, not motion: reduced motion changes nothing here.
 * Returns `[hint, show, clear]`; `show` and `clear` keep their identity.
 */
export function useTimedHint(ms: number): [string | null, (text: string) => void, () => void] {
  const [hint, setHint] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const stop = useCallback(() => {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
  }, []);
  const clear = useCallback(() => {
    stop();
    setHint(null);
  }, [stop]);
  const show = useCallback(
    (text: string) => {
      stop();
      setHint(text);
      timer.current = setTimeout(() => {
        timer.current = null;
        setHint(null);
      }, ms);
    },
    [stop, ms],
  );
  useEffect(() => stop, [stop]);

  return [hint, show, clear];
}
