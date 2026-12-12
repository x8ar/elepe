import { useEffect, useState } from "react";

import { coverPalette, type PaletteSource } from "../label/coverPalette";
import type { TurntableViewState } from "../turntableState";

/** The longest a load waits for its data; a cover that never comes must not hold the record out. */
export const LOAD_WAIT_MS = 1500;

/** Loads an image into the browser's cache, answering once it is there or has failed. */
const preload = (url: string): Promise<void> =>
  new Promise((resolve) => {
    const image = new Image();
    image.onload = () => resolve();
    image.onerror = () => resolve();
    image.src = url;
  });

export interface RecordReadyOptions {
  /** Replaces the app's cover palette source (tests). */
  source?: PaletteSource;
  /** Replaces the browser's image loader (tests). */
  loadImage?: (url: string) => Promise<void>;
  /** Replaces `LOAD_WAIT_MS` (tests). */
  waitMs?: number;
}

/**
 * Whether the record on the platter has what its load needs to draw its first
 * frame whole (G3 F7): its sides (the rings come from them), the colours of its
 * label and its cover in the browser's cache. True with no record, and for a
 * record whose cover is unknown; true at the latest `LOAD_WAIT_MS` after it
 * arrived. The same album asked twice is not waited for twice.
 */
export function useRecordReady(state: TurntableViewState, options: RecordReadyOptions = {}): boolean {
  const { source = coverPalette, loadImage = preload, waitMs = LOAD_WAIT_MS } = options;
  const albumId = state.kind === "record" ? state.snapshot.album_id : null;
  const sides = state.kind === "record" ? state.sides : null;
  const known = sides !== null;
  const imageUrl = sides?.image_url ?? null;
  const key = albumId === null ? null : `${albumId}:${known ? "known" : "unknown"}`;
  const [done, setDone] = useState<string | null>(null);

  useEffect(() => {
    if (key === null || albumId === null || !known) return;
    let live = true;
    const loads = imageUrl === null ? [] : [source.palette(albumId, imageUrl), loadImage(imageUrl)];
    void Promise.allSettled(loads).then(() => {
      if (live) setDone(key);
    });
    return () => {
      live = false;
    };
  }, [key, albumId, known, imageUrl, source, loadImage]);

  useEffect(() => {
    if (key === null) return;
    const timer = setTimeout(() => setDone(key), waitMs);
    return () => clearTimeout(timer);
  }, [key, waitMs]);

  return key === null || done === key;
}
