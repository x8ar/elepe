import { useState, useSyncExternalStore } from "react";

import { AuthContainer } from "./features/auth/AuthContainer";
import { HistoryContainer } from "./features/history/HistoryContainer";
import { ShelfContainer } from "./features/shelf/ShelfContainer";
import { TurntableContainer } from "./features/turntable/TurntableContainer";
import { createTurntableStore } from "./features/turntable/turntableStore";
import { shelfApi, turntableApi } from "./ipc/client";

/**
 * Application root: one small window that shows the shelf with the listening
 * history below it, or the turntable while a record is on the platter. There
 * is no router. The shelf and the history stay mounted, only hidden, so
 * putting the record back finds them as they were.
 * Visual design is pending the design brief.
 */
export function App() {
  const [turntable] = useState(() =>
    createTurntableStore({ ...turntableApi, sides: shelfApi.sides }),
  );
  const onPlatter = useSyncExternalStore(
    turntable.subscribe,
    () => turntable.getState().kind === "record",
  );

  return (
    <main className="app" data-tauri-drag-region>
      <h1>Elepé</h1>
      <AuthContainer />
      <TurntableContainer store={turntable} />
      <div hidden={onPlatter}>
        <ShelfContainer onPutOnTurntable={(albumId) => void turntable.load(albumId)} />
        <HistoryContainer />
      </div>
    </main>
  );
}
