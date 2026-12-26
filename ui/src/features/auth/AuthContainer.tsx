import { useEffect, useState, useSyncExternalStore } from "react";

import { authApi } from "../../ipc/client";
import { AuthView } from "./AuthView";
import { createAuthStore, type AuthStore } from "./authStore";
import { screenFor, type ScreenKey } from "./screenFor";
import { emptySetup } from "./setupStore";

export interface AuthContainerProps {
  /** Replaces the default store; tests and later features share one this way. */
  store?: AuthStore;
}

/**
 * Connects the auth store to the view: asks the backend for the session on
 * mount, follows its changes and forwards the user's intents. All Spotify access stays in Rust.
 */
export function AuthContainer({ store: provided }: AuthContainerProps) {
  const [store] = useState(() => provided ?? createAuthStore(authApi));
  const session = useSyncExternalStore(store.subscribe, store.getState);

  useEffect(() => {
    const stop = store.listen();
    void store.refresh();
    return stop;
  }, [store]);

  const act: Record<ScreenKey["does"], () => void> = {
    connect: () => void store.login(),
    // Does again what failed: the connection, or else asking where the session stands.
    status: () => void store.retry(),
    cancel: () => void store.cancel(),
    // No page opens over the session yet, so nothing is left to go back from.
    back: () => undefined,
    openBox: () => void store.retry(),
  };

  return <AuthView screen={screenFor(session, emptySetup)} onKey={(does) => act[does]()} />;
}
