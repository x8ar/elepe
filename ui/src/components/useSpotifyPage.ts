import { useRef, useState } from "react";

/** What a sleeve says, in the line of the artists, when the browser did not open. */
export const BROWSER_FAILED_TEXT = "The browser did not open";

/**
 * Shows an album on Spotify and remembers whether the last press failed. A press
 * clears the failure before it asks, and only the latest press can tell of one.
 * Without `show` there is nothing to press: `open` is undefined.
 */
export function useSpotifyPage(albumId: string, show?: (albumId: string) => Promise<void>) {
  const [failed, setFailed] = useState(false);
  const latest = useRef(0);

  const press = (ask: (albumId: string) => Promise<void>) => {
    const mine = ++latest.current;
    setFailed(false);
    ask(albumId).catch(() => {
      if (latest.current === mine) setFailed(true);
    });
  };

  return { failed, open: show && (() => press(show)) };
}
