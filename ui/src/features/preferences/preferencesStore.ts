import type { Preferences } from "../../ipc/bindings/Preferences";

/** The backend calls the preferences store depends on. */
export interface PreferencesApi {
  get(): Promise<Preferences>;
  set(preferences: Preferences): Promise<Preferences>;
}

/**
 * What a first launch has: the CRT effect is on, the other two switches are off
 * and the window takes the largest size that fits (`windowScale` null).
 */
export const DEFAULT_PREFERENCES: Preferences = {
  alwaysOnTop: false,
  accessibleFont: false,
  crt: true,
  windowScale: null,
};

/** An observable holder of the display preferences, usable with `useSyncExternalStore`. */
export interface PreferencesStore {
  getState(): Preferences;
  subscribe(listener: () => void): () => void;
  /** Reads the saved preferences. A failure keeps what the store holds. */
  load(): Promise<void>;
  /**
   * Changes some choices and saves them. The store then holds what the backend
   * answers. When the backend refuses, it holds what the backend still has.
   * Changes made while one is in flight wait for it, so they apply in order.
   */
  update(change: Partial<Preferences>): Promise<void>;
}

export function createPreferencesStore(api: PreferencesApi): PreferencesStore {
  let state: Preferences = DEFAULT_PREFERENCES;
  let queue: Promise<void> = Promise.resolve();
  const listeners = new Set<() => void>();

  const adopt = (next: Preferences) => {
    state = next;
    listeners.forEach((listener) => listener());
  };

  const apply = async (change: Partial<Preferences>) => {
    try {
      adopt(await api.set({ ...state, ...change }));
    } catch {
      // The backend may have applied part of the change (the window is pinned
      // but the file could not be written), so ask it what it holds.
      try {
        adopt(await api.get());
      } catch {
        // Nothing better is known; keep what the store had.
      }
    }
  };

  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    async load() {
      try {
        adopt(await api.get());
      } catch {
        // The defaults stand: a launch never waits on a broken preferences file.
      }
    },
    update(change) {
      const run = queue.then(() => apply(change));
      queue = run;
      return run;
    },
  };
}
