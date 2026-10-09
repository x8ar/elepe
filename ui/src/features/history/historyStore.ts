import type { HeardAlbumView } from "../../ipc/bindings/HeardAlbumView";
import type { PlayedTrack } from "../../ipc/bindings/PlayedTrack";
import { toIpcError } from "../../ipc/errors";
import { stateFromAnswers, stateFromFailure, type HistoryViewState } from "./historyState";

/** The backend calls the history store depends on. */
export interface HistoryApi {
  recent(limit: number): Promise<PlayedTrack[]>;
  albums(): Promise<HeardAlbumView[]>;
}

/** How many plays the list asks for. */
export const RECENT_LIMIT = 50;

export interface HistoryStoreOptions {
  /** Time zone for the dates; the listener's own when omitted. */
  timeZone?: string;
}

/** An observable holder of the history state, usable with `useSyncExternalStore`. */
export interface HistoryStore {
  getState(): HistoryViewState;
  subscribe(listener: () => void): () => void;
  /**
   * Reads the history again. What is on screen stays until the answer comes;
   * only a history that is not showing anything goes back to loading.
   */
  refresh(): Promise<void>;
}

export function createHistoryStore(
  api: HistoryApi,
  options: HistoryStoreOptions = {},
): HistoryStore {
  let state: HistoryViewState = { kind: "loading" };
  const listeners = new Set<() => void>();
  // Bumped on every read, so an answer that was already on its way when a newer
  // read began is dropped and the screen never goes back in time.
  let epoch = 0;

  const set = (next: HistoryViewState) => {
    state = next;
    listeners.forEach((listener) => listener());
  };

  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    async refresh() {
      const mine = ++epoch;
      if (state.kind === "unavailable") set({ kind: "loading" });
      try {
        const [plays, albums] = await Promise.all([api.recent(RECENT_LIMIT), api.albums()]);
        if (mine === epoch) set(stateFromAnswers(plays, albums, options.timeZone));
      } catch (raw) {
        if (mine === epoch) set(stateFromFailure(state, toIpcError(raw)));
      }
    },
  };
}
