import type { IpcError } from "../../ipc/bindings/IpcError";
import type { ShelfAlbum } from "../../ipc/bindings/ShelfAlbum";
import { startRefresh, stateFromFailure, stateFromSnapshot, type ShelfViewState } from "./shelfState";

const album: ShelfAlbum = {
  id: "a1",
  title: "Alpha",
  artists: ["Artist"],
  total_tracks: 9,
  image_url: null,
};

const failure = (code: IpcError["code"], retryable: boolean): IpcError => ({
  code,
  message: `fixed copy for ${code}`,
  retryable,
});

const shelf = (over: Partial<Extract<ShelfViewState, { kind: "shelf" }>> = {}): ShelfViewState => ({
  kind: "shelf",
  albums: [album],
  stale: false,
  refreshing: false,
  problem: null,
  ...over,
});

describe("stateFromSnapshot", () => {
  it("logged out is its own state", () => {
    expect(stateFromSnapshot({ state: "logged_out" })).toEqual({ kind: "logged_out" });
  });

  it.each([true, false])("keeps the albums and the stale flag (stale: %s)", (stale) => {
    expect(stateFromSnapshot({ state: "ready", albums: [album], stale, problem: null })).toEqual(shelf({ stale }));
  });

  it("a refresh that stopped part-way gives the albums it has and the problem", () => {
    const stopped = failure("QUOTA_EXCEEDED", false);

    expect(stateFromSnapshot({ state: "ready", albums: [album], stale: true, problem: stopped })).toEqual(
      shelf({ stale: true, problem: { message: "fixed copy for QUOTA_EXCEEDED", retryable: false } }),
    );
  });

  it("an empty shelf is a shelf without albums, not logged out", () => {
    expect(stateFromSnapshot({ state: "ready", albums: [], stale: true, problem: null })).toEqual(
      shelf({ albums: [], stale: true }),
    );
  });
});

describe("startRefresh", () => {
  it("flags the shelf as refreshing and clears an old problem", () => {
    const before = shelf({ stale: true, problem: { message: "old", retryable: true } });

    expect(startRefresh(before)).toEqual(shelf({ stale: true, refreshing: true }));
  });

  it("leaves states that have no shelf alone", () => {
    expect(startRefresh({ kind: "logged_out" })).toEqual({ kind: "logged_out" });
    expect(startRefresh({ kind: "loading" })).toEqual({ kind: "loading" });
  });
});

describe("stateFromFailure", () => {
  it("a failed refresh keeps the cached albums, makes them stale and explains why", () => {
    const next = stateFromFailure(shelf({ refreshing: true }), failure("RATE_LIMITED", true));

    expect(next).toEqual(
      shelf({
        stale: true,
        refreshing: false,
        problem: { message: "fixed copy for RATE_LIMITED", retryable: true },
      }),
    );
  });

  it("a lost session becomes logged out, not an error", () => {
    expect(stateFromFailure(shelf(), failure("LOGGED_OUT", false))).toEqual({ kind: "logged_out" });
  });

  it("a failure with nothing cached to show is an error state", () => {
    expect(stateFromFailure({ kind: "loading" }, failure("STORAGE", false))).toEqual({
      kind: "error",
      message: "fixed copy for STORAGE",
      retryable: false,
    });
  });
});
