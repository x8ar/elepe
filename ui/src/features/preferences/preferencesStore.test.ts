import type { Preferences } from "../../ipc/bindings/Preferences";
import { IpcFailure } from "../../ipc/errors";
import {
  DEFAULT_PREFERENCES,
  createPreferencesStore,
  type PreferencesApi,
} from "./preferencesStore";

const saved: Preferences = {
  alwaysOnTop: true,
  accessibleFont: true,
  crt: false,
  windowScale: null,
};

interface Deferred {
  promise: Promise<Preferences>;
  resolve(value: Preferences): void;
}

function deferred(): Deferred {
  let resolve: Deferred["resolve"] = () => undefined;
  const promise = new Promise<Preferences>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

/** A backend that remembers what was set and counts the calls. */
function fakeApi(
  initial: Preferences = DEFAULT_PREFERENCES,
  overrides: Partial<PreferencesApi> = {},
) {
  const sent: Preferences[] = [];
  let gets = 0;
  let stored = initial;
  const api: PreferencesApi = {
    get: () => {
      gets += 1;
      return Promise.resolve(stored);
    },
    set: (next) => {
      sent.push(next);
      stored = next;
      return Promise.resolve(next);
    },
    ...overrides,
  };
  return { api, sent, gets: () => gets };
}

const storageFailure = new IpcFailure({
  code: "STORAGE",
  message: "Your display preferences could not be saved.",
  retryable: true,
});

describe("preferences store", () => {
  it("starts with the defaults, the CRT effect on, and asks the backend for nothing", () => {
    const backend = fakeApi();

    const store = createPreferencesStore(backend.api);

    expect(store.getState()).toEqual({
      alwaysOnTop: false,
      accessibleFont: false,
      crt: true,
      windowScale: null,
    });
    expect(store.getState()).toEqual(DEFAULT_PREFERENCES);
    expect(backend.gets()).toBe(0);
  });

  it("the defaults hold no window size", () => {
    expect(DEFAULT_PREFERENCES.windowScale).toBeNull();
  });

  it("load adopts what the backend stored", async () => {
    const store = createPreferencesStore(fakeApi(saved).api);

    await store.load();

    expect(store.getState()).toEqual(saved);
  });

  it("a failed load keeps the defaults", async () => {
    const store = createPreferencesStore(
      fakeApi(saved, { get: () => Promise.reject(storageFailure) }).api,
    );

    await store.load();

    expect(store.getState()).toEqual(DEFAULT_PREFERENCES);
  });

  it("update changes one choice, keeps the others and sends the whole preferences", async () => {
    const backend = fakeApi(saved);
    const store = createPreferencesStore(backend.api);
    await store.load();

    await store.update({ crt: true });

    expect(backend.sent).toEqual([{ ...saved, crt: true }]);
    expect(store.getState()).toEqual({ ...saved, crt: true });
  });

  it("update({ windowScale: 2 }) sends all four choices and holds the answer, and update({ windowScale: null }) sends null", async () => {
    const backend = fakeApi(saved);
    const store = createPreferencesStore(backend.api);
    await store.load();

    await store.update({ windowScale: 2 });
    await store.update({ windowScale: null });

    expect(backend.sent).toEqual([
      { alwaysOnTop: true, accessibleFont: true, crt: false, windowScale: 2 },
      { alwaysOnTop: true, accessibleFont: true, crt: false, windowScale: null },
    ]);
    expect(store.getState().windowScale).toBeNull();
  });

  it("update adopts what the backend answers, not what was asked", async () => {
    const store = createPreferencesStore(
      fakeApi(DEFAULT_PREFERENCES, {
        set: () => Promise.resolve({ ...DEFAULT_PREFERENCES, alwaysOnTop: false, crt: false }),
      }).api,
    );

    await store.update({ alwaysOnTop: true });

    expect(store.getState().alwaysOnTop).toBe(false);
    expect(store.getState().crt).toBe(false);
  });

  it("tells listeners about each change, and not after they unsubscribe", async () => {
    const store = createPreferencesStore(fakeApi().api);
    const seen: boolean[] = [];
    const unsubscribe = store.subscribe(() => seen.push(store.getState().accessibleFont));

    await store.update({ accessibleFont: true });
    unsubscribe();
    await store.update({ accessibleFont: false });

    expect(seen).toEqual([true]);
  });

  it("after a refused change it shows what the backend still holds", async () => {
    const backend = fakeApi(DEFAULT_PREFERENCES, { set: () => Promise.reject(storageFailure) });
    const store = createPreferencesStore(backend.api);

    await store.update({ alwaysOnTop: true });

    expect(store.getState()).toEqual(DEFAULT_PREFERENCES);
    expect(backend.gets()).toBe(1);
  });

  it("after a save that failed but pinned the window it shows the pin the backend kept", async () => {
    const pinned = { ...DEFAULT_PREFERENCES, alwaysOnTop: true };
    const store = createPreferencesStore(
      fakeApi(pinned, { set: () => Promise.reject(storageFailure) }).api,
    );

    await store.update({ alwaysOnTop: true });

    expect(store.getState()).toEqual(pinned);
  });

  it("keeps what it had when the backend cannot be read after a refusal either", async () => {
    const store = createPreferencesStore(
      fakeApi(saved, {
        set: () => Promise.reject(storageFailure),
        get: () => Promise.reject(storageFailure),
      }).api,
    );

    await store.update({ crt: false });

    expect(store.getState()).toEqual(DEFAULT_PREFERENCES);
  });

  it("applies quick changes in the order they were made", async () => {
    const first = deferred();
    const calls: Preferences[] = [];
    const api: PreferencesApi = {
      get: () => Promise.resolve(DEFAULT_PREFERENCES),
      set: (next) => {
        calls.push(next);
        return calls.length === 1 ? first.promise : Promise.resolve(next);
      },
    };
    const store = createPreferencesStore(api);

    const one = store.update({ accessibleFont: true });
    const two = store.update({ crt: false });
    // The second change waits for the first, however long that takes.
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(calls).toHaveLength(1);
    first.resolve({ ...DEFAULT_PREFERENCES, accessibleFont: true });
    await Promise.all([one, two]);

    expect(calls).toEqual([
      { ...DEFAULT_PREFERENCES, accessibleFont: true },
      { ...DEFAULT_PREFERENCES, accessibleFont: true, crt: false },
    ]);
    expect(store.getState()).toEqual({ ...DEFAULT_PREFERENCES, accessibleFont: true, crt: false });
  });
});
