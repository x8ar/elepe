import { useState, useSyncExternalStore } from "react";

import { AuthContainer } from "./features/auth/AuthContainer";
import { HistoryContainer } from "./features/history/HistoryContainer";
import {
  createPreferencesStore,
  type PreferencesStore,
} from "./features/preferences/preferencesStore";
import { ShelfContainer } from "./features/shelf/ShelfContainer";
import { TurntableContainer } from "./features/turntable/TurntableContainer";
import { createTurntableStore } from "./features/turntable/turntableStore";
import { TopBarContainer } from "./features/window/TopBarContainer";
import { preferencesApi, shelfApi, turntableApi } from "./ipc/client";

export interface AppProps {
  /**
   * The display preferences `main.tsx` loaded before the first render. Without
   * them the app starts from the defaults and loads nothing (tests).
   */
  preferences?: PreferencesStore;
}

/**
 * Application root: one small window that shows the shelf with the listening
 * history below it, or the turntable while a record is on the platter. There
 * is no router. The shelf and the history stay mounted, only hidden, so
 * putting the record back finds them as they were. The top bar is the window's
 * drag region; the content is not.
 * Visual design is pending the design brief.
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
      <main className="app">
        <h1>Elepé</h1>
        <AuthContainer />
        <TurntableContainer store={turntable} />
        <div hidden={onPlatter}>
          <ShelfContainer onPutOnTurntable={(albumId) => void turntable.load(albumId)} />
          <HistoryContainer />
        </div>
      </main>
    </>
  );
}
