import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";

import { shelfApi, spotifyPagesApi } from "../../ipc/client";
import { ShelfView } from "./ShelfView";
import { createShelfStore, type ShelfStore } from "./shelfStore";

export interface ShelfContainerProps {
  /** Replaces the default store; tests share one this way. */
  store?: ShelfStore;
  /** Whether the Spotify session is connected; undefined while that is not known. */
  connected?: boolean;
  /** Puts an album on the turntable; the sleeve offers it only when given. */
  onPutOnTurntable?: (albumId: string) => void;
  /** Keys that sit with the crate's flip keys (the App-owned History key). */
  keys?: ReactNode;
  /** Asks again for something else that failed (the turntable); see `ShelfView`. */
  onRetryOther?: () => void;
}

/**
 * Connects the shelf store to the view. On mount it asks for the cached shelf
 * and then a refresh, and it follows the Spotify session it is told: when it
 * becomes connected the shelf loads, when it stops being so the shelf goes. All Spotify access stays in Rust.
 */
export function ShelfContainer({
  store: provided,
  connected,
  onPutOnTurntable,
  keys,
  onRetryOther,
}: ShelfContainerProps) {
  const [store] = useState(() => provided ?? createShelfStore(shelfApi));
  const { shelf, sleeve, shown } = useSyncExternalStore(store.subscribe, store.getState);

  useEffect(() => {
    void store.load();
  }, [store]);

  // On a change only: the mount has loaded already, and a session first found connected is the one it loaded.
  const known = useRef(connected);
  useEffect(() => {
    if (connected === undefined) return;
    const before = known.current;
    known.current = connected;
    if (before === false && connected) void store.load();
    if (before === true && !connected) store.loggedOut();
  }, [connected, store]);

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
      onOpenSpotify={spotifyPagesApi.openAlbum}
      keys={keys}
      onRetryOther={onRetryOther}
    />
  );
}
