import { useState, useSyncExternalStore } from "react";

import { Panel } from "./components/Panel";
import { AuthContainer } from "./features/auth/AuthContainer";
import { HistoryContainer } from "./features/history/HistoryContainer";
import {
  createPreferencesStore,
  type PreferencesStore,
} from "./features/preferences/preferencesStore";
import { ShelfContainer } from "./features/shelf/ShelfContainer";
import { ART_SIZE, layers } from "./features/turntable/scene/layout";
import { TurntableContainer } from "./features/turntable/TurntableContainer";
import { createTurntableStore } from "./features/turntable/turntableStore";
import { TopBarContainer } from "./features/window/TopBarContainer";
import { preferencesApi, shelfApi, turntableApi } from "./ipc/client";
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
 * is hidden and the platter belongs to the record. There is no router. The
 * panel stays mounted, only hidden, so putting the record back finds the shelf
 * as it was. The top bar is the window's drag region; the stage is not.
 */
export function App({ preferences: provided }: AppProps) {
  const [preferences] = useState(() => provided ?? createPreferencesStore(preferencesApi));
  const [turntable] = useState(() =>
    createTurntableStore({ ...turntableApi, sides: shelfApi.sides }),
  );
  const onPlatter = useSyncExternalStore(
    turntable.subscribe,
    () => turntable.getState().kind === "record",
  );

  return (
    <>
      <TopBarContainer preferences={preferences} />
      <main
        className="device"
        style={{ "--art-w": ART_SIZE.width, "--art-h": ART_SIZE.height } as React.CSSProperties}
      >
        <h1 className="sr-only">Elepé</h1>
        <TurntableContainer store={turntable} />
        <Panel rect={layers.sleeveBack} className="device__panel" hidden={onPlatter}>
          <AuthContainer />
          <ShelfContainer onPutOnTurntable={(albumId) => void turntable.load(albumId)} />
          <HistoryContainer />
        </Panel>
      </main>
    </>
  );
}
