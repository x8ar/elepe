import { useEffect, useState, useSyncExternalStore } from "react";

import type { Phase } from "../../ipc/bindings/Phase";
import { historyApi } from "../../ipc/client";
import { onTurntableState } from "../../ipc/events";
import { HistoryView } from "./HistoryView";
import { returnedToIdle } from "./historyState";
import { createHistoryStore, type HistoryStore } from "./historyStore";

export interface HistoryContainerProps {
  /** Replaces the default store; tests share one this way. */
  store?: HistoryStore;
}

/**
 * Connects the history store to the view. It reads the history on mount and
 * again whenever the turntable goes back to idle, so a record that was just
 * heard in full shows up without a restart. Reads only: nothing here can
 * start sound, and all Spotify access stays in Rust.
 */
export function HistoryContainer({ store: provided }: HistoryContainerProps) {
  const [store] = useState(() => provided ?? createHistoryStore(historyApi));
  const state = useSyncExternalStore(store.subscribe, store.getState);

  useEffect(() => {
    void store.refresh();

    // `listen` is asynchronous: if the component goes away first, stop as soon
    // as the subscription exists.
    let active = true;
    let stop: (() => void) | undefined;
    let phase: Phase | null = null;
    onTurntableState((snapshot) => {
      if (returnedToIdle(phase, snapshot.phase)) void store.refresh();
      phase = snapshot.phase;
    })
      .then((unlisten) => {
        if (active) stop = unlisten;
        else unlisten();
      })
      .catch(() => {
        // Without the event the history still shows what it read; it just will
        // not notice a record going back until it is asked again.
        console.warn("Could not listen for turntable changes.");
      });

    return () => {
      active = false;
      stop?.();
    };
  }, [store]);

  return <HistoryView state={state} onRetry={() => void store.refresh()} />;
}
