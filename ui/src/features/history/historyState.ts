import type { HeardAlbumView } from "../../ipc/bindings/HeardAlbumView";
import type { IpcError } from "../../ipc/bindings/IpcError";
import type { Phase } from "../../ipc/bindings/Phase";
import type { PlayedTrack } from "../../ipc/bindings/PlayedTrack";

/** A failure worth telling the user about. */
export interface Problem {
  message: string;
  retryable: boolean;
}

/** An album heard in full, ready to show. */
export interface HeardAlbumEntry {
  key: string;
  title: string;
  /** Artists joined for display; empty when the album has left the shelf. */
  artists: string;
  /** When the last side ran out, as the RFC 3339 text the backend sent. */
  at: string;
  /** The same instant as a readable date. */
  when: string;
}

/** A track that was played, ready to show. */
export interface PlayEntry {
  key: string;
  title: string;
  artists: string;
  at: string;
  /** The same instant as a readable date and time. */
  when: string;
}

/** Every state the history can be in. Rust is the source of truth. */
export type HistoryViewState =
  | { kind: "loading" }
  | { kind: "empty" }
  | {
      kind: "ready";
      albums: HeardAlbumEntry[];
      plays: PlayEntry[];
      /** The last refresh failed; what was already shown stays. */
      problem: Problem | null;
    }
  | { kind: "unavailable"; message: string; retryable: boolean };

/** Shown for an album that has left the shelf: the backend sends no title for it. */
export const UNNAMED_ALBUM = "An album no longer on the shelf";

/** Shown for a play stored without a title (older rows). */
export const UNNAMED_TRACK = "An unnamed track";

/** Formats an RFC 3339 instant, or says that it cannot be read. */
function formatInstant(at: string, options: Intl.DateTimeFormatOptions, unknown: string): string {
  const instant = new Date(at);
  return Number.isNaN(instant.getTime())
    ? unknown
    : new Intl.DateTimeFormat("en-US", options).format(instant);
}

/** A date such as `Oct 8, 2026`; `timeZone` defaults to the listener's own. */
export function formatHeardOn(at: string, timeZone?: string): string {
  return formatInstant(at, { dateStyle: "medium", timeZone }, "At an unknown date");
}

/** A date and time such as `Oct 8, 2026, 3:04 PM`. */
export function formatPlayedAt(at: string, timeZone?: string): string {
  const options = { dateStyle: "medium", timeStyle: "short", timeZone } as const;
  return formatInstant(at, options, "At an unknown time");
}

/** Maps what the backend reports to a UI state. */
export function stateFromAnswers(
  plays: PlayedTrack[],
  albums: HeardAlbumView[],
  timeZone?: string,
): HistoryViewState {
  if (plays.length === 0 && albums.length === 0) return { kind: "empty" };
  return {
    kind: "ready",
    albums: albums.map((album) => ({
      key: `${album.album_id}|${album.completed_at}`,
      title: album.title ?? UNNAMED_ALBUM,
      artists: album.artists.join(", "),
      at: album.completed_at,
      when: formatHeardOn(album.completed_at, timeZone),
    })),
    plays: plays.map((play, index) => ({
      // The same track can be played twice at one instant: the position tells them apart.
      key: `${play.played_at}#${index}`,
      title: play.title === "" ? UNNAMED_TRACK : play.title,
      artists: play.artists.join(", "),
      at: play.played_at,
      when: formatPlayedAt(play.played_at, timeZone),
    })),
    problem: null,
  };
}

/**
 * Maps a failed command to a UI state. A failed refresh keeps what is shown
 * and flags it; with nothing shown the history is unavailable.
 */
export function stateFromFailure(state: HistoryViewState, error: IpcError): HistoryViewState {
  if (state.kind === "ready") {
    return { ...state, problem: { message: error.message, retryable: error.retryable } };
  }
  return { kind: "unavailable", message: error.message, retryable: error.retryable };
}

/**
 * Whether the turntable just gave a record back: it is idle now and was not
 * idle before. `previous` is `null` until the first state is seen, which counts
 * as not idle, because a record may have been on the platter when we started.
 */
export function returnedToIdle(previous: Phase | null, next: Phase): boolean {
  return next === "idle" && previous !== "idle";
}
