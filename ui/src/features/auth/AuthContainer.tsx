import { useEffect, useState, useSyncExternalStore } from "react";

import { authApi } from "../../ipc/client";
import { AuthView } from "./AuthView";
import { createAuthStore, type AuthStore } from "./authStore";
import { screenFor, type ScreenKey } from "./screenFor";
import { createSetupStore, type SetupStore } from "./setupStore";

export interface AuthContainerProps {
  /** Replaces the default store; tests and later features share one this way. */
  store?: AuthStore;
  /** The set up over that store; the app makes it once, beside it. */
  setup?: SetupStore;
}

/**
 * Connects the auth and set up stores to the view: asks the backend for the session on
 * mount, follows its changes and forwards the user's intents. All Spotify access stays in Rust.
 */
export function AuthContainer({ store: provided, setup: providedSetup }: AuthContainerProps) {
  const [store] = useState(() => provided ?? createAuthStore(authApi));
  const [setup] = useState(() => providedSetup ?? createSetupStore(store));
  const session = useSyncExternalStore(store.subscribe, store.getState);
  const opened = useSyncExternalStore(setup.subscribe, setup.getState);

  useEffect(() => {
    const stop = store.listen();
    void store.refresh();
    return stop;
  }, [store]);

  const act: Record<ScreenKey["does"], () => void> = {
    connect: () => void setup.connect(),
    status: () => void store.refresh(),
    logout: () => void store.logout(),
    cancel: () => void store.cancel(),
    help: () => void setup.help(),
    back: setup.back,
    setUpAgain: setup.openStart,
    next: setup.next,
    haveId: setup.haveId,
    open: () => void setup.openPage(),
    terms: () => void setup.openTerms(),
    privacy: () => void setup.openPrivacy(),
    agree: setup.agree,
    copy: () => void setup.copy(),
  };

  return (
    <AuthView
      screen={screenFor(session, opened)}
      text={opened.text}
      onType={setup.type}
      onKey={(does) => act[does]()}
    />
  );
}
