import type { AlbumSidesView } from "../../ipc/bindings/AlbumSidesView";
import type { ShelfSnapshot } from "../../ipc/bindings/ShelfSnapshot";
import { toIpcError } from "../../ipc/errors";
import {
  startRefresh,
  stateFromFailure,
  stateFromSnapshot,
  type ShelfViewState,
  type SleeveState,
} from "./shelfState";

/** The backend calls the shelf store depends on. */
export interface ShelfApi {
  list(): Promise<ShelfSnapshot>;
  sync(): Promise<ShelfSnapshot>;
  sides(albumId: string): Promise<AlbumSidesView>;
}

/** The album on show in the crate: its id and where it is in the list (the id wins when the list changes). */
export interface ShownAlbum {
  id: string;
  index: number;
}

/** Everything the shelf area renders. */
export interface ShelfStoreState {
  shelf: ShelfViewState;
  sleeve: SleeveState;
  /** The crate's album, or null before it has been flipped or asked for (the crate then shows the first). */
  shown: ShownAlbum | null;
}

/** An observable holder of the shelf state, usable with `useSyncExternalStore`. */
export interface ShelfStore {
  getState(): ShelfStoreState;
  subscribe(listener: () => void): () => void;
  /** Shows the cached shelf at once, then refreshes it from Spotify. */
  load(): Promise<void>;
  /** Tries the refresh again (or the whole load, when nothing is shown yet). */
  refresh(): Promise<void>;
  /** The session ended: hide the shelf and ignore answers still on their way. */
  loggedOut(): void;
  openSleeve(albumId: string): Promise<void>;
  closeSleeve(): void;
  /** Shows the album at `index` in the crate (clamped to the albums there are). */
  flipTo(index: number): void;
  /**
   * The cover the shelf holds for an album, or null (no such album, no cover, no list, no session). The trip's cover is
   * `sides?.image_url ?? coverOf(id)`, so it is a picture on the very first tick, before the sides are known (R3-5).
   */
  coverOf(albumId: string): string | null;
  /**
   * Closes the open sleeve and shows `albumId` in the crate (R3-6): a trip starts on, and an eject ends on, that cover.
   * With the list loaded and no such album the crate keeps what it had; with the list not loaded the id is kept and
   * resolved when it arrives.
   */
  returnToCrate(albumId: string): void;
}

export function createShelfStore(api: ShelfApi): ShelfStore {
  let state: ShelfStoreState = { shelf: { kind: "loading" }, sleeve: { kind: "closed" }, shown: null };
  // An album the crate was asked to show before the list was there: resolved when it arrives, and it wins over `shown`.
  let wanted: string | null = null;
  const listeners = new Set<() => void>();
  // Bumped whenever the shelf is (re)loaded or the session ends, so an answer
  // that was already on its way when that happened is dropped.
  let shelfEpoch = 0;
  let sleeveEpoch = 0;

  /**
   * Where the album on show is in a list that has just arrived (R3-6): the kept id first, then the id on show, and if
   * that one is gone its old index, clamped to the new list. An empty list shows nothing, and no session shows nothing.
   */
  const shownIn = (shelf: ShelfViewState): ShownAlbum | null => {
    if (shelf.kind === "logged_out") return null;
    if (shelf.kind !== "shelf") return state.shown;
    const { albums } = shelf;
    if (albums.length === 0) return null;
    const at = (id: string | null) => (id === null ? -1 : albums.findIndex((candidate) => candidate.id === id));
    const found = at(wanted);
    if (found >= 0) return { id: albums[found]!.id, index: found };
    const kept = at(state.shown?.id ?? null);
    if (kept >= 0) return { id: albums[kept]!.id, index: kept };
    if (state.shown === null) return null;
    const index = Math.min(state.shown.index, albums.length - 1);
    return { id: albums[index]!.id, index };
  };

  const set = (next: Partial<ShelfStoreState>) => {
    const shown = next.shelf === undefined || next.shown !== undefined ? next.shown : shownIn(next.shelf);
    if (next.shelf?.kind === "shelf" || next.shelf?.kind === "logged_out") wanted = null;
    state = { ...state, ...next, ...(shown === undefined ? null : { shown }) };
    listeners.forEach((listener) => listener());
  };

  /** Applies a backend answer unless something newer has happened since. */
  const settle = (epoch: number, next: ShelfViewState) => {
    if (epoch === shelfEpoch) set({ shelf: next });
  };

  const refreshFrom = async (epoch: number) => {
    set({ shelf: startRefresh(state.shelf) });
    try {
      settle(epoch, stateFromSnapshot(await api.sync()));
    } catch (raw) {
      if (epoch === shelfEpoch) set({ shelf: stateFromFailure(state.shelf, toIpcError(raw)) });
    }
  };

  const load = async () => {
    const epoch = ++shelfEpoch;
    set({ shelf: { kind: "loading" } });
    try {
      settle(epoch, stateFromSnapshot(await api.list()));
    } catch (raw) {
      settle(epoch, stateFromFailure(state.shelf, toIpcError(raw)));
      return;
    }
    if (epoch === shelfEpoch && state.shelf.kind === "shelf") await refreshFrom(epoch);
  };

  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    load,
    async refresh() {
      const { shelf } = state;
      if (shelf.kind === "shelf") {
        if (!shelf.refreshing) await refreshFrom(shelfEpoch);
      } else if (shelf.kind !== "loading") {
        await load();
      }
    },
    loggedOut() {
      shelfEpoch += 1;
      sleeveEpoch += 1;
      set({ shelf: { kind: "logged_out" }, sleeve: { kind: "closed" } });
    },
    coverOf(albumId) {
      const { shelf } = state;
      if (shelf.kind !== "shelf") return null;
      return shelf.albums.find((candidate) => candidate.id === albumId)?.image_url ?? null;
    },
    flipTo(index) {
      const { shelf } = state;
      if (shelf.kind !== "shelf" || shelf.albums.length === 0) return;
      const at = Math.min(shelf.albums.length - 1, Math.max(0, index));
      set({ shown: { id: shelf.albums[at]!.id, index: at } });
    },
    returnToCrate(albumId) {
      const { shelf, sleeve } = state;
      if (sleeve.kind !== "closed") sleeveEpoch += 1;
      const closed: SleeveState = sleeve.kind === "closed" ? sleeve : { kind: "closed" };
      if (shelf.kind !== "shelf") {
        wanted = albumId;
        if (closed !== sleeve) set({ sleeve: closed });
        return;
      }
      const index = shelf.albums.findIndex((candidate) => candidate.id === albumId);
      const shown = index >= 0 ? { id: albumId, index } : state.shown;
      // Nothing to tell when the crate is already there and the sleeve already closed (the app asks after every change of list).
      if (closed === sleeve && shown?.id === state.shown?.id && shown?.index === state.shown?.index) return;
      set({ sleeve: closed, shown });
    },
    async openSleeve(albumId) {
      const epoch = ++sleeveEpoch;
      set({ sleeve: { kind: "loading", albumId } });
      try {
        const sides = await api.sides(albumId);
        if (epoch === sleeveEpoch) set({ sleeve: { kind: "open", sides } });
      } catch (raw) {
        if (epoch === sleeveEpoch) {
          set({ sleeve: { kind: "error", albumId, message: toIpcError(raw).message } });
        }
      }
    },
    closeSleeve() {
      sleeveEpoch += 1;
      set({ sleeve: { kind: "closed" } });
    },
  };
}
