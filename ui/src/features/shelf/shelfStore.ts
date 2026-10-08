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

/** Everything the shelf area renders. */
export interface ShelfStoreState {
  shelf: ShelfViewState;
  sleeve: SleeveState;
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
}

export function createShelfStore(api: ShelfApi): ShelfStore {
  let state: ShelfStoreState = { shelf: { kind: "loading" }, sleeve: { kind: "closed" } };
  const listeners = new Set<() => void>();
  // Bumped whenever the shelf is (re)loaded or the session ends, so an answer
  // that was already on its way when that happened is dropped.
  let shelfEpoch = 0;
  let sleeveEpoch = 0;

  const set = (next: Partial<ShelfStoreState>) => {
    state = { ...state, ...next };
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
