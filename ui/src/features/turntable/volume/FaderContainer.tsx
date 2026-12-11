import { useEffect, useState, useSyncExternalStore } from "react";

import type { VolumeView } from "../../../ipc/bindings/VolumeView";
import { volumeApi } from "../../../ipc/client";
import type { FaultCode } from "../turntableState";
import { FaderView } from "./FaderView";
import { createVolumeStore, shownOf, type VolumeStore } from "./volumeStore";

export interface FaderContainerProps {
  /** The volume the last turntable poll carried, if a record is on the platter. */
  polled?: VolumeView | null;
  /** Replaces the default store (tests). */
  store?: VolumeStore;
  /** Told why the last request failed, and again with `null` when it no longer has. */
  onFault?: (fault: FaultCode | null) => void;
  /**
   * Whether a Spotify session is connected. Without one the fader makes no
   * request, tells no fault and is off with its reason; it reads again when
   * the session connects. Defaults to connected.
   */
  loggedIn?: boolean;
}

/**
 * Connects the volume store to the fader. It reads the volume when the deck
 * mounts and whenever the window gains focus (with no record the driver does
 * not poll), and takes the volume each turntable poll carries. A failure is
 * not told here: it goes up through `onFault`, to the display's rows. While
 * nobody is logged in none of that happens: there is nothing to ask.
 */
export function FaderContainer({
  polled = null,
  store: provided,
  onFault,
  loggedIn = true,
}: FaderContainerProps) {
  const [store] = useState(() => provided ?? createVolumeStore(volumeApi));
  const state = useSyncExternalStore(store.subscribe, store.getState);

  useEffect(() => {
    if (!loggedIn) return;
    void store.refresh();
    const onFocus = () => void store.refresh();
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [store, loggedIn]);

  useEffect(() => {
    if (loggedIn && polled) store.receive(polled);
  }, [store, polled, loggedIn]);

  const fault = loggedIn ? state.fault : null;
  useEffect(() => onFault?.(fault), [onFault, fault]);

  return <FaderView shown={loggedIn ? shownOf(state) : { kind: "logged_out" }} onInput={store.input} />;
}
