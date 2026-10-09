import type { HeardAlbumView } from "../../ipc/bindings/HeardAlbumView";
import type { PlayedTrack } from "../../ipc/bindings/PlayedTrack";
import { IpcFailure } from "../../ipc/errors";
import { UNNAMED_ALBUM } from "./historyState";
import {
  createHistoryStore,
  RECENT_LIMIT,
  type HistoryApi,
  type HistoryStore,
} from "./historyStore";

const album = (id: string): HeardAlbumView => ({
  album_id: id,
  title: `Album ${id}`,
  artists: ["Artist"],
  completed_at: "2026-10-08T12:00:00.000Z",
});

const play = (title: string): PlayedTrack => ({
  title,
  artists: ["Artist"],
  played_at: "2026-10-08T12:00:00.000Z",
});

const failure = (retryable: boolean) =>
  new IpcFailure({ code: "STORAGE", message: "The saved data could not be read.", retryable });

interface Deferred<T> {
  promise: Promise<T>;
  resolve(value: T): void;
}

function deferred<T>(): Deferred<T> {
  let resolve: Deferred<T>["resolve"] = () => undefined;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

interface Calls {
  recent: number[];
  albums: number;
}

/** A backend with one play and one album; `overrides` replace single calls. */
function fakeApi(overrides: Partial<HistoryApi> = {}): HistoryApi & { calls: Calls } {
  const calls: Calls = { recent: [], albums: 0 };
  return {
    calls,
    recent: (limit) => {
      calls.recent.push(limit);
      return Promise.resolve([play("Opening")]);
    },
    albums: () => {
      calls.albums += 1;
      return Promise.resolve([album("a")]);
    },
    ...overrides,
  };
}

/** The kinds of state a store went through. */
function trace(store: HistoryStore): string[] {
  const seen: string[] = [];
  store.subscribe(() => seen.push(store.getState().kind));
  return seen;
}

describe("createHistoryStore", () => {
  it("starts out loading, before anything is asked", () => {
    const api = fakeApi();

    expect(createHistoryStore(api).getState()).toEqual({ kind: "loading" });
    expect(api.calls).toEqual({ recent: [], albums: 0 });
  });

  it("reads the recent plays and the albums together and shows both", async () => {
    const api = fakeApi();
    const store = createHistoryStore(api, { timeZone: "UTC" });

    await store.refresh();

    const state = store.getState();
    expect(state.kind === "ready" && state.plays.map((p) => p.title)).toEqual(["Opening"]);
    expect(state.kind === "ready" && state.albums.map((a) => a.title)).toEqual(["Album a"]);
    expect(api.calls).toEqual({ recent: [RECENT_LIMIT], albums: 1 });
  });

  it("is empty when the listener has nothing in either list", async () => {
    const store = createHistoryStore(
      fakeApi({ recent: () => Promise.resolve([]), albums: () => Promise.resolve([]) }),
    );

    await store.refresh();

    expect(store.getState()).toEqual({ kind: "empty" });
  });

  it("keeps what is shown while it reads again, then swaps in the new answer", async () => {
    const second = deferred<HeardAlbumView[]>();
    let reads = 0;
    const store = createHistoryStore(
      fakeApi({
        albums: () => (++reads === 1 ? Promise.resolve([album("a")]) : second.promise),
      }),
    );
    await store.refresh();
    const seen = trace(store);

    const pending = store.refresh();
    expect(seen).toEqual([]);
    expect(store.getState().kind === "ready" && store.getState()).toMatchObject({
      albums: [{ title: "Album a" }],
    });
    second.resolve([album("a"), album("b")]);
    await pending;

    const state = store.getState();
    expect(state.kind === "ready" && state.albums.map((a) => a.title)).toEqual([
      "Album a",
      "Album b",
    ]);
    expect(seen).toEqual(["ready"]);
  });

  it("shows loading again when it retries with nothing on screen", async () => {
    let fail = true;
    const store = createHistoryStore(
      fakeApi({
        albums: () => (fail ? Promise.reject(failure(true)) : Promise.resolve([album("a")])),
      }),
    );
    await store.refresh();
    expect(store.getState().kind).toBe("unavailable");
    fail = false;
    const seen = trace(store);

    await store.refresh();

    expect(seen).toEqual(["loading", "ready"]);
  });

  it("is unavailable, with the copy and the retry flag, when the first read fails", async () => {
    const store = createHistoryStore(fakeApi({ recent: () => Promise.reject(failure(true)) }));

    await store.refresh();

    expect(store.getState()).toEqual({
      kind: "unavailable",
      message: "The saved data could not be read.",
      retryable: true,
    });
  });

  it("keeps the lists and flags the failure when a later read fails", async () => {
    let fail = false;
    const store = createHistoryStore(
      fakeApi({
        albums: () => (fail ? Promise.reject(failure(false)) : Promise.resolve([album("a")])),
      }),
    );
    await store.refresh();
    fail = true;

    await store.refresh();

    const state = store.getState();
    expect(state.kind === "ready" && state.problem).toEqual({
      message: "The saved data could not be read.",
      retryable: false,
    });
    expect(state.kind === "ready" && state.albums).toHaveLength(1);
  });

  it("clears the flagged failure once a read works again", async () => {
    let fail = false;
    const store = createHistoryStore(
      fakeApi({
        albums: () => (fail ? Promise.reject(failure(true)) : Promise.resolve([album("a")])),
      }),
    );
    await store.refresh();
    fail = true;
    await store.refresh();
    fail = false;

    await store.refresh();

    expect(store.getState().kind === "ready" && store.getState()).toMatchObject({ problem: null });
  });

  it("treats any rejection as an error and never shows its text", async () => {
    const store = createHistoryStore(
      fakeApi({ recent: () => Promise.reject(new Error("C:\\Users\\someone\\elepe.db")) }),
    );

    await store.refresh();

    expect(store.getState()).toEqual({
      kind: "unavailable",
      message: "Something went wrong.",
      retryable: false,
    });
  });

  it("drops an older answer that arrives after a newer one", async () => {
    const slow = deferred<HeardAlbumView[]>();
    let reads = 0;
    const store = createHistoryStore(
      fakeApi({
        albums: () => (++reads === 1 ? slow.promise : Promise.resolve([album("new")])),
      }),
    );

    const first = store.refresh();
    await store.refresh();
    slow.resolve([album("old")]);
    await first;

    const state = store.getState();
    expect(state.kind === "ready" && state.albums.map((a) => a.title)).toEqual(["Album new"]);
  });

  it("drops an older failure that arrives after a newer answer", async () => {
    let rejectSlow: (reason: unknown) => void = () => undefined;
    let reads = 0;
    const store = createHistoryStore(
      fakeApi({
        albums: () =>
          ++reads === 1
            ? new Promise<HeardAlbumView[]>((_resolve, reject) => (rejectSlow = reject))
            : Promise.resolve([album("new")]),
      }),
    );

    const first = store.refresh();
    await store.refresh();
    rejectSlow(failure(true));
    await first;

    const state = store.getState();
    expect(state.kind === "ready" && state.albums.map((a) => a.title)).toEqual(["Album new"]);
    expect(state.kind === "ready" && state.problem).toBeNull();
  });

  it("names an album that left the shelf with neutral copy", async () => {
    const store = createHistoryStore(
      fakeApi({
        albums: () => Promise.resolve([{ ...album("gone"), title: null, artists: [] }]),
      }),
    );

    await store.refresh();

    const state = store.getState();
    expect(state.kind === "ready" && state.albums[0]?.title).toBe(UNNAMED_ALBUM);
  });

  it("stops telling a listener that unsubscribed", async () => {
    const store = createHistoryStore(fakeApi());
    const listener = vi.fn();
    const stop = store.subscribe(listener);
    stop();

    await store.refresh();

    expect(listener).not.toHaveBeenCalled();
  });
});
