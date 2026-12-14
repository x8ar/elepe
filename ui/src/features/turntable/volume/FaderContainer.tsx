import { useEffect, useState, useSyncExternalStore } from "react";

import type { VolumeView } from "../../../ipc/bindings/VolumeView";
import { volumeApi } from "../../../ipc/client";
import { FaderView } from "./FaderView";
import { createVolumeStore, shownOf, type VolumeStore } from "./volumeStore";

export interface FaderContainerProps {
  /** The volume the last turntable poll carried, if a record is on the platter. */
  polled?: VolumeView | null;
  /** Replaces the default store (tests). */
  store?: VolumeStore;
}

/**
 * Connects the volume store to the fader. It reads the volume when the deck
 * mounts and whenever the window gains focus (with no record the driver does
 * not poll), and takes the volume each turntable poll carries.
 */
export function FaderContainer({ polled = null, store: provided }: FaderContainerProps) {
  const [store] = useState(() => provided ?? createVolumeStore(volumeApi));
  const state = useSyncExternalStore(store.subscribe, store.getState);

  useEffect(() => {
    void store.refresh();
    const onFocus = () => void store.refresh();
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [store]);

  useEffect(() => {
    if (polled) store.receive(polled);
  }, [store, polled]);

  return <FaderView shown={shownOf(state)} fault={state.fault} onInput={store.input} />;
}
