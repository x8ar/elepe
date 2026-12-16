import { useEffect, useState, useSyncExternalStore, type ReactNode } from "react";

import { shelfApi } from "../../ipc/client";
import { onAuthChanged } from "../../ipc/events";
import { ShelfView } from "./ShelfView";
import { createShelfStore, type ShelfStore } from "./shelfStore";

export interface ShelfContainerProps {
  /** Replaces the default store; tests share one this way. */
  store?: ShelfStore;
  /** Puts an album on the turntable; the sleeve offers it only when given. */
  onPutOnTurntable?: (albumId: string) => void;
  /** Keys that sit with the crate's flip keys (the App-owned History key). */
  keys?: ReactNode;
  /** Asks again for something else that failed (the turntable); see `ShelfView`. */
  onRetryOther?: () => void;
}

/**
 * Connects the shelf store to the view. On mount it asks for the cached shelf
 * and then a refresh, and it follows the Spotify session: a login loads the
 * shelf, a logout hides it. All Spotify access stays in Rust.
 */
export function ShelfContainer({
  store: provided,
  onPutOnTurntable,
  keys,
  onRetryOther,
}: ShelfContainerProps) {
  const [store] = useState(() => provided ?? createShelfStore(shelfApi));
  const { shelf, sleeve, shown } = useSyncExternalStore(store.subscribe, store.getState);

  useEffect(() => {
    void store.load();

    // `listen` is asynchronous: if the component goes away first, stop as soon
    // as the subscription exists.
    let active = true;
    let stop: (() => void) | undefined;
    onAuthChanged((snapshot) => {
      if (snapshot.state === "logged_in") void store.load();
      else store.loggedOut();
    })
      .then((unlisten) => {
        if (active) stop = unlisten;
        else unlisten();
      })
      .catch(() => {
        // Without the event the shelf still works; it just will not notice a
        // login or logout until it is asked again.
        console.warn("Could not listen for Spotify session changes.");
      });

    return () => {
      active = false;
      stop?.();
    };
  }, [store]);

  return (
    <ShelfView
      state={shelf}
      sleeve={sleeve}
      shown={shown}
      onFlipTo={store.flipTo}
      onRefresh={() => void store.refresh()}
      onOpen={(albumId) => void store.openSleeve(albumId)}
      onCloseSleeve={store.closeSleeve}
      onPutOnTurntable={onPutOnTurntable}
      keys={keys}
      onRetryOther={onRetryOther}
    />
  );
}
