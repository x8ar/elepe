import { useEffect, useState } from "react";

import type { UpdateSnapshot } from "../../ipc/bindings/UpdateSnapshot";
import { hasNews } from "./updatePage";

/** What the key of the top bar is for. */
export type UpdateKeyKind = "update" | "news";

/** How long the word stands beside the key: two slow blinks in the first half (topBar.css). */
export const WORD_MS = 8_000;

/** The key that shows, if any. A version on offer, or on its way, goes before the news. */
export function keyFor(snapshot: UpdateSnapshot | null): UpdateKeyKind | null {
  if (!snapshot) return null;
  if (snapshot.offered) return "update";
  return snapshot.news && hasNews(snapshot.installed) ? "news" : null;
}

/**
 * Which word stands beside the key: that of the key, for `WORD_MS`, the first
 * time each key shows in a run. It goes with its key, and when a page is `opened`.
 */
export function useKeyWord(kind: UpdateKeyKind | null, opened: boolean): UpdateKeyKind | null {
  const [told, setTold] = useState<readonly UpdateKeyKind[]>([]);
  const [word, setWord] = useState<UpdateKeyKind | null>(null);
  if (kind !== null && !told.includes(kind)) {
    setTold([...told, kind]);
    setWord(kind);
  } else if (word !== null && (word !== kind || opened)) setWord(null);

  useEffect(() => {
    if (word === null) return;
    const timer = setTimeout(() => setWord(null), WORD_MS);
    return () => clearTimeout(timer);
  }, [word]);
  return word;
}
