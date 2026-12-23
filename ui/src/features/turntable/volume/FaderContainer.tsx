import { useEffect, useRef, useState, useSyncExternalStore } from "react";

import type { VolumeView } from "../../../ipc/bindings/VolumeView";
import { volumeApi } from "../../../ipc/client";
import type { FaultCode } from "../turntableState";
import { FaderView } from "./FaderView";
import { createVolumeStore, shownOf, type VolumeStore } from "./volumeStore";

function sameView(a: VolumeView | null, b: VolumeView): boolean {
  if (a === null || a.state !== b.state) return false;
  return a.state !== "level" || (b.state === "level" && a.percent === b.percent);
}

export interface FaderContainerProps {
  /** The volume the last turntable poll carried, if a record is on the platter. */
  polled?: VolumeView | null;
  /**
   * The album on the platter: an id, `null` for none, `undefined` while that
   * is not known yet. A change from one to another, to a record or to none,
   * reads the volume again.
   */
  albumId?: string | null;
  /**
   * Whether the needle is down on a side, `undefined` while that is not known
   * yet. Dropping it wakes a device, whose level the fader may not have read
   * yet, so the volume is read again when this turns true. Not for the first
   * value it knows (the mount read covers it), and not when the needle is lifted.
   */
  playing?: boolean;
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
 * mounts, whenever the window gains focus (the one read the app makes for the
 * focus, turntable included) and whenever the album on the
 * platter changes (a load, an eject or a disc change: the driver has not
 * polled for the new state, so the last answer may be stale) and whenever the
 * needle goes down (a drop wakes a device), and takes the volume each
 * turntable poll carries. A failure is
 * not told here: it goes up through `onFault`, to the display's rows; a read
 * refused because of a wait is no failure to tell, unlike a refused set. While
 * nobody is logged in none of that happens: there is nothing to ask.
 */
export function FaderContainer({
  polled = null,
  albumId,
  playing,
  store: provided,
  onFault,
  loggedIn = true,
}: FaderContainerProps) {
  const [store] = useState(() => provided ?? createVolumeStore(volumeApi));
  const state = useSyncExternalStore(store.subscribe, store.getState);

  useEffect(() => {
    if (!loggedIn) return;
    void store.refresh();
    const onFocus = () => void store.refresh(true);
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [store, loggedIn]);

  // The platter the fader last knew; the first one is read by the mount above.
  const platter = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    if (albumId === undefined) return;
    const changed = platter.current !== undefined && platter.current !== albumId;
    platter.current = albumId;
    if (changed && loggedIn) void store.refresh();
  }, [store, albumId, loggedIn]);

  // The needle as the fader last knew it: only the edge from up to down reads
  // again; the first value is read by the mount above.
  const needle = useRef<boolean | undefined>(undefined);
  useEffect(() => {
    if (playing === undefined) return;
    const down = playing && needle.current === false;
    needle.current = playing;
    if (down && loggedIn) void store.refresh();
  }, [store, playing, loggedIn]);

  // A poll is news only when it differs from the one before it: the driver
  // polls lazily while a side plays, so every command answer and state event
  // in between repeats a cached level that may be minutes old and would pull the
  // cap back from a level the listener just set. A `null` poll is no poll and
  // leaves the memory alone; the direct reads (mount, focus, platter, needle,
  // login) are the authority at their own moments, so nothing resets it.
  const lastPolled = useRef<VolumeView | null>(null);
  useEffect(() => {
    if (!polled) return;
    const news = !sameView(lastPolled.current, polled);
    lastPolled.current = polled;
    if (news && loggedIn) store.receive(polled);
  }, [store, polled, loggedIn]);

  const fault = loggedIn ? state.fault : null;
  useEffect(() => onFault?.(fault), [onFault, fault]);

  return <FaderView shown={loggedIn ? shownOf(state) : { kind: "logged_out" }} onInput={store.input} />;
}
