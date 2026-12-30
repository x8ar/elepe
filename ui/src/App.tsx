import { useEffect, useRef, useState, useSyncExternalStore } from "react";

import { Panel } from "./components/Panel";
import { PixelButton } from "./components/PixelButton";
import { AuthContainer } from "./features/auth/AuthContainer";
import { isConnected, lostSession } from "./features/auth/authState";
import { createAuthStore } from "./features/auth/authStore";
import { createSetupStore } from "./features/auth/setupStore";
import { HistoryContainer } from "./features/history/HistoryContainer";
import {
  createPreferencesStore,
  type PreferencesStore,
} from "./features/preferences/preferencesStore";
import { ShelfContainer } from "./features/shelf/ShelfContainer";
import { createShelfStore } from "./features/shelf/shelfStore";
import { ART_SIZE, panelRects } from "./features/turntable/scene/layout";
import { TurntableContainer } from "./features/turntable/TurntableContainer";
import { createTurntableStore } from "./features/turntable/turntableStore";
import type { UpdatePageName } from "./features/update/updatePage";
import { createUpdateStore } from "./features/update/updateStore";
import { useScreenFocus } from "./features/window/screenFocus";
import { TextMetricsProvider } from "./features/window/TextMetricsContext";
import { TopBarContainer } from "./features/window/TopBarContainer";
import { authApi, preferencesApi, shelfApi, turntableApi, updateApi } from "./ipc/client";
import "./styles/device.css";

export interface AppProps {
  /**
   * The display preferences `main.tsx` loaded before the first render. Without
   * them the app starts from the defaults and loads nothing (tests).
   */
  preferences?: PreferencesStore;
}

/**
 * Application root, the device: one stage of 200 x 300 art pixels. The scene
 * (the chassis and everything drawn on it) fills it, the turntable's text sits
 * in the display, and a panel over the platter holds the Spotify session, the
 * shelf and the listening history. While a record is on the platter the panel
 * is gone and the platter belongs to the record: the turntable's panel stage
 * hides it whole for a load and brings it back whole for an eject (no
 * mask, R5-7), and owns its `hidden` (R3-3). There is no router. The panel stays mounted, only
 * hidden, so putting the record back finds the shelf as it was. The top bar is the window's drag region; the stage is not. The
 * text metrics (line, key and entry heights at the window's scale and font) are
 * provided to every view from here. Until the Spotify session is connected, its
 * state is a gate that takes the place of the shelf and the history (both stay
 * mounted, hidden); once it is, the gate is gone and the account name and "Log
 * out" are in the settings panel (the top bar opens it) and nowhere else. The
 * one `AuthStore` is shared by the gate and the settings panel. The panel's open
 * state is held here: the device is `inert` while the panel is open.
 */
export function App({ preferences: provided }: AppProps) {
  const [preferences] = useState(() => provided ?? createPreferencesStore(preferencesApi));
  const [turntable] = useState(() =>
    createTurntableStore({ ...turntableApi, sides: shelfApi.sides }),
  );
  const [shelfStore] = useState(() => createShelfStore(shelfApi));
  const onPlatter = useSyncExternalStore(
    turntable.subscribe,
    () => turntable.getState().kind === "record",
  );
  // The album on the platter, if any: the crate shows its cover whenever a trip starts or ends (R3-6).
  const platterAlbum = useSyncExternalStore(turntable.subscribe, () => {
    const state = turntable.getState();
    return state.kind === "record" ? state.snapshot.album_id : null;
  });
  const shelfState = useSyncExternalStore(shelfStore.subscribe, () => shelfStore.getState().shelf);
  // While the platter holds album X, the crate is on X and its sleeve and the history are closed, whenever X or the list
  // changes: this covers a restart with a record on the platter, a load from outside and an album flipped away from. By the
  // time of the eject nothing is left to close, so the trip ends on the right cover.
  useEffect(() => {
    if (platterAlbum !== null) shelfStore.returnToCrate(platterAlbum);
  }, [platterAlbum, shelfState, shelfStore]);
  // A turntable that failed and can be asked again has its Try again in the shelf
  // panel, which covers the strip where the turntable would otherwise put it.
  const turntableRetry = useSyncExternalStore(turntable.subscribe, () => {
    const state = turntable.getState();
    return state.kind === "error" && state.retryable;
  });
  const device = useRef<HTMLElement>(null);
  // The record slides out after the turntable has said it is gone: the shelf panel
  // shows when the slide has ended, not at its start (G3 F6).
  const [ejecting, setEjecting] = useState(false);
  // Focus is on a visible key at launch and when the record goes back (G3 F13).
  useScreenFocus(device, onPlatter || ejecting);
  const [auth] = useState(() => createAuthStore(authApi));
  // Made once beside it, so that a page the listener opened stays while they look elsewhere.
  const [setup] = useState(() => createSetupStore(auth));
  const connected = useSyncExternalStore(auth.subscribe, () => auth.getState().kind === "connected");
  const session = useSyncExternalStore(auth.subscribe, () => isConnected(auth.getState()));
  // Checked and not connected: the display says to connect before asking for a record. While the check runs it
  // does not, so a connected listener never sees that text.
  const connectFirst = useSyncExternalStore(auth.subscribe, () => {
    const { kind } = auth.getState();
    return kind !== "connected" && kind !== "loading";
  });
  // With a record on, the gate is behind it: the display says how the connection was lost.
  const lost = useSyncExternalStore(auth.subscribe, () => lostSession(auth.getState()));
  // The settings panel is over the device; while it is open the device behind it
  // is `inert`, so Tab and assistive technology stay in the panel and the top bar.
  const [settingsOpen, setSettingsOpen] = useState(false);
  // The pages about updates lie over the device in the same way. Nothing opens them but a key.
  const [updates] = useState(() => createUpdateStore(updateApi));
  useEffect(() => updates.listen(), [updates]);
  const [updatePages, setUpdatePages] = useState<readonly UpdatePageName[]>([]);
  const covered = settingsOpen || updatePages.length > 0;
  // Counts the times Settings closed for the session screen: its page takes focus once the device is no longer inert,
  // also when it was already the page that showed.
  const [toSession, setToSession] = useState(0);
  useEffect(() => {
    if (toSession > 0) device.current?.querySelector<HTMLElement>("#auth-heading")?.focus();
  }, [toSession]);

  // The panel holds the shelf or, after the History key, the history: one at a
  // time, in the same area. Both stay mounted so each keeps what it loaded.
  const [showHistory, setShowHistory] = useState(false);
  // The history shows only while no record is on the platter, and the flag is cleared when a record arrives. That reset
  // does not go through `swap`, so it moves no focus.
  const historyShown = showHistory && !onPlatter;
  const [wasOnPlatter, setWasOnPlatter] = useState(onPlatter);
  if (onPlatter !== wasOnPlatter) {
    setWasOnPlatter(onPlatter);
    if (onPlatter) setShowHistory(false);
  }
  // Counts the deletions of everything. The history starts again with each, so none of it stays in memory.
  const [deletions, setDeletions] = useState(0);
  const historyKey = useRef<HTMLButtonElement>(null);
  const backKey = useRef<HTMLButtonElement>(null);
  const swapped = useRef(false);
  const shownBefore = useRef(showHistory);
  useEffect(() => {
    if (shownBefore.current === showHistory) return;
    shownBefore.current = showHistory;
    // The key that was pressed is gone: keep keyboard focus on the one that replaced it.
    if (!swapped.current || onPlatter) return;
    (showHistory ? backKey : historyKey).current?.focus();
  }, [showHistory, onPlatter]);
  const swap = (history: boolean) => {
    swapped.current = true;
    setShowHistory(history);
  };

  return (
    <TextMetricsProvider preferences={preferences}>
      <TopBarContainer
        preferences={preferences}
        auth={auth}
        setup={setup}
        recordOn={onPlatter}
        onShowSession={() => setToSession((times) => times + 1)}
        settingsOpen={settingsOpen}
        onSettingsOpenChange={setSettingsOpen}
        updates={updates}
        updatePages={updatePages}
        onUpdatePagesChange={setUpdatePages}
        onDeleted={() => setDeletions((times) => times + 1)}
      />
      <main
        ref={device}
        className="device"
        inert={covered}
        style={{ "--art-w": ART_SIZE.width, "--art-h": ART_SIZE.height } as React.CSSProperties}
      >
        <h1 className="sr-only">Elepé</h1>
        <TurntableContainer
          store={turntable}
          loggedIn={connected}
          onEjecting={setEjecting}
          coverOf={shelfStore.coverOf}
          settingsOpen={covered}
          connectFirst={connectFirst}
          lost={lost}
          panel={
            <Panel rect={panelRects.shelf} className="device__panel">
              <AuthContainer store={auth} setup={setup} />
              {connected && historyShown && (
                <PixelButton ref={backKey} className="history__back" onClick={() => swap(false)}>
                  Back to the shelf
                </PixelButton>
              )}
              <div hidden={!connected || historyShown}>
                <ShelfContainer
                  store={shelfStore}
                  connected={session}
                  onPutOnTurntable={(albumId) => {
                    // The crate is on this cover, and the sleeve closed, before the first tick of the trip.
                    shelfStore.returnToCrate(albumId);
                    void turntable.load(albumId);
                  }}
                  onRetryOther={turntableRetry ? () => void turntable.refresh() : undefined}
                  keys={
                    <PixelButton ref={historyKey} onClick={() => swap(true)}>
                      History
                    </PixelButton>
                  }
                />
              </div>
              <div hidden={!connected || !historyShown}>
                <HistoryContainer key={deletions} />
              </div>
            </Panel>
          }
        />
      </main>
    </TextMetricsProvider>
  );
}
