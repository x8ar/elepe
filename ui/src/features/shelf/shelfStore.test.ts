import type { AlbumSidesView } from "../../ipc/bindings/AlbumSidesView";
import type { ShelfAlbum } from "../../ipc/bindings/ShelfAlbum";
import type { ShelfSnapshot } from "../../ipc/bindings/ShelfSnapshot";
import { IpcFailure } from "../../ipc/errors";
import { createShelfStore, type ShelfApi, type ShelfStore } from "./shelfStore";

const album = (id: string): ShelfAlbum => ({
  id,
  title: `Album ${id}`,
  artists: ["Artist"],
  total_tracks: 8,
  image_url: null,
});

const ready = (ids: string[], stale: boolean): ShelfSnapshot => ({
  state: "ready",
  albums: ids.map(album),
  stale,
  problem: null,
});

const sidesOf = (id: string): AlbumSidesView => ({
  album_id: id,
  title: `Album ${id}`,
  artists: ["Artist"],
  image_url: null,
  sides: [],
});

const failure = (code: "RATE_LIMITED" | "STORAGE" | "LOGGED_OUT", retryable: boolean) =>
  new IpcFailure({ code, message: `copy for ${code}`, retryable });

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
  list: number;
  sync: number;
  sides: string[];
}

/** A backend with a one-album cache and a two-album library; `overrides` replace single calls. */
function fakeApi(overrides: Partial<ShelfApi> = {}): ShelfApi & { calls: Calls } {
  const calls: Calls = { list: 0, sync: 0, sides: [] };
  return {
    calls,
    list: () => {
      calls.list += 1;
      return Promise.resolve(ready(["a"], true));
    },
    sync: () => {
      calls.sync += 1;
      return Promise.resolve(ready(["a", "b"], false));
    },
    sides: (id) => {
      calls.sides.push(id);
      return Promise.resolve(sidesOf(id));
    },
    ...overrides,
  };
}

/** The shelf states a store went through, as short labels. */
function trace(store: ShelfStore): string[] {
  const seen: string[] = [];
  store.subscribe(() => {
    const { shelf } = store.getState();
    seen.push(
      shelf.kind === "shelf"
        ? `shelf:${shelf.albums.length}:${shelf.stale ? "stale" : "fresh"}${shelf.refreshing ? ":refreshing" : ""}`
        : shelf.kind,
    );
  });
  return seen;
}

describe("load", () => {
  it("shows the cached shelf first, then refreshes it", async () => {
    const api = fakeApi();
    const store = createShelfStore(api);
    const seen = trace(store);

    await store.load();

    expect(seen).toEqual(["loading", "shelf:1:stale", "shelf:1:stale:refreshing", "shelf:2:fresh"]);
    expect(api.calls).toMatchObject({ list: 1, sync: 1 });
  });

  it("does not refresh when logged out", async () => {
    const api = fakeApi({ list: () => Promise.resolve({ state: "logged_out" }) });
    const store = createShelfStore(api);

    await store.load();

    expect(store.getState().shelf).toEqual({ kind: "logged_out" });
    expect(api.calls.sync).toBe(0);
  });

  it.each([
    ["STORAGE", false],
    ["RATE_LIMITED", true],
  ] as const)(
    "a failing list (%s) is an error state and nothing is refreshed",
    async (code, retryable) => {
      const api = fakeApi({ list: () => Promise.reject(failure(code, retryable)) });
      const store = createShelfStore(api);

      await store.load();

      expect(store.getState().shelf).toEqual({
        kind: "error",
        message: `copy for ${code}`,
        retryable,
      });
      expect(api.calls.sync).toBe(0);
    },
  );

  it("a refresh that stopped part-way replaces the albums and shows the problem", async () => {
    const stopped: ShelfSnapshot = {
      state: "ready",
      albums: ["a", "b"].map(album),
      stale: true,
      problem: { code: "RATE_LIMITED", message: "copy for RATE_LIMITED", retryable: true },
    };
    const store = createShelfStore(fakeApi({ sync: () => Promise.resolve(stopped) }));

    await store.load();

    expect(store.getState().shelf).toEqual({
      kind: "shelf",
      albums: ["a", "b"].map(album),
      stale: true,
      refreshing: false,
      problem: { message: "copy for RATE_LIMITED", retryable: true, paused: false },
    });
  });

  it("a failing refresh keeps the cached albums, stale, with the reason", async () => {
    const api = fakeApi({ sync: () => Promise.reject(failure("RATE_LIMITED", true)) });
    const store = createShelfStore(api);

    await store.load();

    expect(store.getState().shelf).toEqual({
      kind: "shelf",
      albums: [album("a")],
      stale: true,
      refreshing: false,
      problem: { message: "copy for RATE_LIMITED", retryable: true, paused: false },
    });
  });

  it.each([
    ["a LOGGED_OUT error", () => Promise.reject(failure("LOGGED_OUT", false))],
    ["a logged_out snapshot", () => Promise.resolve<ShelfSnapshot>({ state: "logged_out" })],
  ])("a refresh that finds the session gone ends logged out (%s)", async (_label, sync) => {
    const store = createShelfStore(fakeApi({ sync }));

    await store.load();

    expect(store.getState().shelf).toEqual({ kind: "logged_out" });
  });

  it("a newer load supersedes one still waiting for its answer", async () => {
    const slow = deferred<ShelfSnapshot>();
    let first = true;
    const api = fakeApi({
      list: () => {
        if (first) {
          first = false;
          return slow.promise;
        }
        return Promise.resolve(ready(["fresh"], true));
      },
    });
    const store = createShelfStore(api);

    const older = store.load();
    await store.load();
    slow.resolve(ready(["old"], true));
    await older;

    const { shelf } = store.getState();
    expect(shelf.kind === "shelf" && shelf.albums.map((a) => a.id)).toEqual(["a", "b"]);
    expect(api.calls.sync).toBe(1);
  });
});

describe("refresh", () => {
  it("repeats only the refresh when a shelf is shown", async () => {
    const api = fakeApi({ sync: () => Promise.reject(failure("RATE_LIMITED", true)) });
    const store = createShelfStore(api);
    await store.load();

    await store.refresh();

    expect(api.calls.list).toBe(1);
    expect(store.getState().shelf).toMatchObject({ kind: "shelf", stale: true, refreshing: false });
  });

  it("ignores a second request while one is running", async () => {
    const running = deferred<ShelfSnapshot>();
    let syncs = 0;
    const store = createShelfStore(
      fakeApi({
        sync: () => {
          syncs += 1;
          return running.promise;
        },
      }),
    );
    const loading = store.load();
    await vi.waitFor(() => expect(store.getState().shelf).toMatchObject({ refreshing: true }));

    await store.refresh();
    running.resolve(ready(["a"], false));
    await loading;

    expect(syncs).toBe(1);
    expect(store.getState().shelf).toMatchObject({ stale: false, refreshing: false });
  });

  it("loads from scratch when nothing is shown yet", async () => {
    let failList = true;
    const store = createShelfStore(
      fakeApi({
        list: () =>
          failList ? Promise.reject(failure("STORAGE", true)) : Promise.resolve(ready(["a"], true)),
      }),
    );
    await store.load();
    failList = false;

    await store.refresh();

    expect(store.getState().shelf).toMatchObject({ kind: "shelf", stale: false });
  });
});

describe("loggedOut", () => {
  it("hides the shelf and ignores answers that arrive afterwards", async () => {
    const pending = deferred<ShelfSnapshot>();
    const store = createShelfStore(fakeApi({ sync: () => pending.promise }));
    const loading = store.load();
    await vi.waitFor(() => expect(store.getState().shelf).toMatchObject({ refreshing: true }));

    store.loggedOut();
    pending.resolve(ready(["a", "b"], false));
    await loading;

    expect(store.getState().shelf).toEqual({ kind: "logged_out" });
  });
});

describe("sleeve", () => {
  it("opens an album pressed onto sides", async () => {
    const api = fakeApi();
    const store = createShelfStore(api);
    const seen: string[] = [];
    store.subscribe(() => seen.push(store.getState().sleeve.kind));

    await store.openSleeve("a");

    expect(seen).toEqual(["loading", "open"]);
    expect(store.getState().sleeve).toEqual({ kind: "open", sides: sidesOf("a") });
    expect(api.calls.sides).toEqual(["a"]);
  });

  it("reports an album whose sides cannot be read", async () => {
    const store = createShelfStore(
      fakeApi({ sides: () => Promise.reject(failure("STORAGE", false)) }),
    );

    await store.openSleeve("a");

    expect(store.getState().sleeve).toEqual({
      kind: "error",
      albumId: "a",
      message: "copy for STORAGE",
    });
  });

  it("closes, and the last album asked for wins over a slower earlier one", async () => {
    const slow = deferred<AlbumSidesView>();
    const store = createShelfStore(
      fakeApi({ sides: (id) => (id === "slow" ? slow.promise : Promise.resolve(sidesOf(id))) }),
    );

    const first = store.openSleeve("slow");
    await store.openSleeve("quick");
    slow.resolve(sidesOf("slow"));
    await first;
    expect(store.getState().sleeve).toEqual({ kind: "open", sides: sidesOf("quick") });

    store.closeSleeve();
    expect(store.getState().sleeve).toEqual({ kind: "closed" });
  });

  it("is closed when the session ends", async () => {
    const store = createShelfStore(fakeApi());
    await store.openSleeve("a");

    store.loggedOut();

    expect(store.getState().sleeve).toEqual({ kind: "closed" });
  });
});


describe("the album on show in the crate (R3-6)", () => {
  /** A store whose cached list is `ids` and whose refresh gives `fresh`. */
  const loaded = async (ids: string[], fresh: string[] = ids) => {
    const api = fakeApi({
      list: () => Promise.resolve(ready(ids, true)),
      sync: () => Promise.resolve(ready(fresh, false)),
    });
    const store = createShelfStore(api);
    await store.load();
    return { api, store };
  };
  const shown = (store: ShelfStore) => store.getState().shown;

  it("shows no album before the crate has been used, and flips to an index with its id", async () => {
    const { store } = await loaded(["a", "b", "c"]);
    expect(shown(store)).toBeNull();

    store.flipTo(2);
    expect(shown(store)).toEqual({ id: "c", index: 2 });
    store.flipTo(0);
    expect(shown(store)).toEqual({ id: "a", index: 0 });
  });

  it("clamps a flip to the albums there are, and flips nothing when no shelf is shown", async () => {
    const { store } = await loaded(["a", "b", "c"]);
    store.flipTo(9);
    expect(shown(store)).toEqual({ id: "c", index: 2 });
    store.flipTo(-4);
    expect(shown(store)).toEqual({ id: "a", index: 0 });

    const empty = createShelfStore(fakeApi());
    empty.flipTo(1);
    expect(shown(empty)).toBeNull();
  });

  it("returnToCrate shows the album, whichever the crate was on, and closes the open sleeve", async () => {
    const { store } = await loaded(["a", "b", "c"]);
    store.flipTo(1);
    await store.openSleeve("b");
    expect(store.getState().sleeve.kind).toBe("open");

    store.returnToCrate("c");

    expect(shown(store)).toEqual({ id: "c", index: 2 });
    expect(store.getState().sleeve).toEqual({ kind: "closed" });
  });

  it("returnToCrate for an album that is not on the shelf keeps what the crate had, and still closes the sleeve", async () => {
    const { store } = await loaded(["a", "b", "c"]);
    store.flipTo(1);
    await store.openSleeve("b");

    store.returnToCrate("gone");

    expect(shown(store)).toEqual({ id: "b", index: 1 });
    expect(store.getState().sleeve).toEqual({ kind: "closed" });
    expect(store.getState().shelf).toMatchObject({ kind: "shelf", albums: [{ id: "a" }, { id: "b" }, { id: "c" }] });
  });

  it("with the list not loaded yet the id is kept and resolved when it arrives", async () => {
    const late = deferred<ShelfSnapshot>();
    const store = createShelfStore(fakeApi({ list: () => late.promise, sync: () => new Promise(() => undefined) }));
    const loading = store.load();

    store.returnToCrate("c");
    expect(shown(store)).toBeNull();
    late.resolve(ready(["a", "b", "c"], true));
    await Promise.resolve();
    await Promise.resolve();

    expect(shown(store)).toEqual({ id: "c", index: 2 });
    void loading;
  });

  it("a kept id that is not in the list that arrives leaves the crate where it was", async () => {
    const late = deferred<ShelfSnapshot>();
    const store = createShelfStore(fakeApi({ list: () => late.promise, sync: () => new Promise(() => undefined) }));
    void store.load();

    store.returnToCrate("gone");
    late.resolve(ready(["a", "b"], true));
    await Promise.resolve();
    await Promise.resolve();

    expect(shown(store)).toBeNull();
    expect(store.getState().shelf.kind).toBe("shelf");
  });

  it("when the album on show is gone from the new list, its index is clamped", async () => {
    let list = ["a", "b", "c", "d"];
    const store = createShelfStore(
      fakeApi({
        list: () => Promise.resolve(ready(list, true)),
        sync: () => Promise.resolve(ready(list, false)),
      }),
    );
    await store.load();
    store.flipTo(3);
    expect(shown(store)).toEqual({ id: "d", index: 3 });

    list = ["a", "b"];
    await store.refresh();

    expect(shown(store)).toEqual({ id: "b", index: 1 });
  });

  it("a new list moves the album on show to where its id now is", async () => {
    let list = ["a", "b", "c"];
    const store = createShelfStore(
      fakeApi({
        list: () => Promise.resolve(ready(list, true)),
        sync: () => Promise.resolve(ready(list, false)),
      }),
    );
    await store.load();
    store.flipTo(1);

    list = ["z", "y", "a", "b", "c"];
    await store.refresh();

    expect(shown(store)).toEqual({ id: "b", index: 3 });
  });

  it("a logout clears the album on show and a kept id, and a failed refresh keeps it", async () => {
    const { store } = await loaded(["a", "b", "c"]);
    store.flipTo(2);

    store.loggedOut();
    expect(shown(store)).toBeNull();
    expect(store.getState().sleeve).toEqual({ kind: "closed" });

    const failing = createShelfStore(
      fakeApi({
        list: () => Promise.resolve(ready(["a", "b"], true)),
        sync: () => Promise.reject(failure("RATE_LIMITED", true)),
      }),
    );
    await failing.load();
    failing.flipTo(1);
    await failing.refresh();
    expect(shown(failing)).toEqual({ id: "b", index: 1 });
  });
});


describe("coverOf (R3-5)", () => {
  const withCovers = (): ShelfSnapshot => ({
    state: "ready",
    albums: [
      { ...album("a"), image_url: "https://i.scdn.co/image/a" },
      { ...album("b"), image_url: null },
    ],
    stale: false,
    problem: null,
  });

  it("is the cover the shelf holds for the album: its url, or null when the album has none or is not on the shelf", async () => {
    const store = createShelfStore(fakeApi({ list: () => Promise.resolve(withCovers()), sync: () => Promise.resolve(withCovers()) }));
    await store.load();

    expect(store.coverOf("a")).toBe("https://i.scdn.co/image/a");
    expect(store.coverOf("b")).toBeNull();
    expect(store.coverOf("gone")).toBeNull();
  });

  it("is null while the list is not loaded and once the session has ended, and follows a new list", async () => {
    let list = withCovers();
    const store = createShelfStore(fakeApi({ list: () => Promise.resolve(list), sync: () => Promise.resolve(list) }));
    expect(store.coverOf("a")).toBeNull();

    await store.load();
    expect(store.coverOf("a")).toBe("https://i.scdn.co/image/a");
    list = { state: "ready", albums: [{ ...album("a"), image_url: "https://i.scdn.co/image/a2" }], stale: false, problem: null };
    await store.refresh();
    expect(store.coverOf("a")).toBe("https://i.scdn.co/image/a2");

    store.loggedOut();
    expect(store.coverOf("a")).toBeNull();
  });

  it("can be handed on as a bare function: it needs no `this`", async () => {
    const store = createShelfStore(fakeApi({ list: () => Promise.resolve(withCovers()), sync: () => Promise.resolve(withCovers()) }));
    await store.load();
    const { coverOf } = store;

    expect(coverOf("a")).toBe("https://i.scdn.co/image/a");
  });
});
