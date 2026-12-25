import { useEffect, useState, useSyncExternalStore } from "react";

import { authApi } from "../../ipc/client";
import { AuthView } from "./AuthView";
import { createAuthStore, type AuthStore } from "./authStore";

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
  const state = useSyncExternalStore(store.subscribe, store.getState);

  useEffect(() => {
    const stop = store.listen();
    void store.refresh();
    return stop;
  }, [store]);

  return (
    <AuthView
      state={state}
      onLogin={() => void store.login()}
      onRetry={() => void store.retry()}
      onCancel={() => void store.cancel()}
    />
  );
}
