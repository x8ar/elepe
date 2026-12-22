import type { AlbumSidesView } from "../../ipc/bindings/AlbumSidesView";
import type { IpcError } from "../../ipc/bindings/IpcError";
import type { ShelfAlbum } from "../../ipc/bindings/ShelfAlbum";
import type { ShelfSnapshot } from "../../ipc/bindings/ShelfSnapshot";

/** A sleeve on the shelf; views import the type from here, not from the IPC layer. */
export type { ShelfAlbum };

/** A failure worth telling the user about. */
export interface Problem {
  message: string;
  retryable: boolean;
  /** The request quota is used up, so refreshing waits. */
  paused: boolean;
}

/** Every state the shelf can be in. Rust is the source of truth. */
export type ShelfViewState =
  | { kind: "loading" }
  | { kind: "logged_out" }
  | {
      kind: "shelf";
      albums: ShelfAlbum[];
      /** Not yet confirmed against Spotify in this session. */
      stale: boolean;
      refreshing: boolean;
      /** The last refresh failed; the albums stored up to then are still shown. */
      problem: Problem | null;
    }
  | { kind: "error"; message: string; retryable: boolean };

/** The open sleeve (an album pressed onto sides), if any. */
export type SleeveState =
  | { kind: "closed" }
  | { kind: "loading"; albumId: string }
  | { kind: "open"; sides: AlbumSidesView }
  | { kind: "error"; albumId: string; message: string };

/** What the view keeps of a failed command. */
function problemFrom({ code, message, retryable }: IpcError): Problem {
  return { message, retryable, paused: code === "QUOTA_EXCEEDED" };
}

/** Maps what the backend reports to a UI state. */
export function stateFromSnapshot(snapshot: ShelfSnapshot): ShelfViewState {
  switch (snapshot.state) {
    case "logged_out":
      return { kind: "logged_out" };
    case "ready":
      return {
        kind: "shelf",
        albums: snapshot.albums,
        stale: snapshot.stale,
        refreshing: false,
        problem: snapshot.problem && problemFrom(snapshot.problem),
      };
  }
}

/** Marks a shelf as being refreshed and forgets an earlier failure. */
export function startRefresh(state: ShelfViewState): ShelfViewState {
  return state.kind === "shelf" ? { ...state, refreshing: true, problem: null } : state;
}

/**
 * Maps a failed command to a UI state. A failed refresh keeps the cached
 * shelf and flags it; a session that is gone becomes `logged_out`.
 */
export function stateFromFailure(state: ShelfViewState, error: IpcError): ShelfViewState {
  if (error.code === "LOGGED_OUT") return { kind: "logged_out" };
  if (state.kind === "shelf") {
    return {
      ...state,
      stale: true,
      refreshing: false,
      problem: problemFrom(error),
    };
  }
  return { kind: "error", message: error.message, retryable: error.retryable };
}
