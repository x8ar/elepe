import { useLayoutEffect, useState, useSyncExternalStore } from "react";

import type { Motion } from "./motion/useMotion";
import type { TurntableViewState } from "./turntableState";

export type RecordState = Extract<TurntableViewState, { kind: "record" }>;

/**
 * Holds the last record the hook has seen, and tells when it lets go. It is written in an effect (after the commit
 * that showed the record) and read in render, so a state that has just gone empty still finds it; only letting go is
 * announced, which is what re-renders the hook.
 */
class Keeper {
  kept: RecordState | null = null;
  private version = 0;
  private readonly listeners = new Set<() => void>();

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getVersion = (): number => this.version;

  keep(record: RecordState): void {
    this.kept = record;
  }

  release(): void {
    if (this.kept === null) return;
    this.kept = null;
    this.version += 1;
    this.listeners.forEach((listener) => listener());
  }
}

/**
 * The record the deck is drawn for (R3-3): the record state while there is one and, once it goes, the last one until
 * the engine is no longer busy. An eject empties the state on its first frame, but the strip's keys, the plate's
 * counter and the Drop key stay drawn as they were through the arm's swing, the trip and the first whole tick of the
 * panel, until the returning shelf covers them. The scene and the overlay read it for the cover, the label and the
 * rings of the record that is leaving, and the view for the keys; the display, the heading, the spoken clock and
 * every live region never do, so nothing is announced from it.
 *
 * It lets go in a layout effect that runs after `useMotion` has seen the new state (the hook must be called after
 * it), so the keys are never unmounted for one render, and an eject with no trip (reduced motion, or before the
 * landing) lets go at once: the engine is not busy then. Its answer to "busy" is read from the engine itself in the
 * effect, never from the value of the render, which is one state behind.
 */
export function useShownRecord(state: TurntableViewState, busy: Motion["busy"]): RecordState | null {
  const live = state.kind === "record" ? state : null;
  const [keeper] = useState(() => new Keeper());
  useSyncExternalStore(keeper.subscribe, keeper.getVersion);
  // Subscribes the hook to the engine, so the effect runs again when the engine goes quiet.
  const busyNow = useSyncExternalStore(busy.subscribe, busy.get);

  useLayoutEffect(() => {
    if (live !== null) keeper.keep(live);
    else if (!busy.get()) keeper.release();
  }, [live, keeper, busy, busyNow]);

  return live ?? keeper.kept;
}
