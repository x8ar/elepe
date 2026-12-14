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
  /** The same instant as a readable date; the accessible name, in full. */
  when: string;
  /** The date as the screen shows it: short, and with no year in the current year. */
  short: string;
}

/** A track that was played, ready to show. */
export interface PlayEntry {
  key: string;
  title: string;
  artists: string;
  at: string;
  /** The same instant as a readable date and time; the accessible name, in full. */
  when: string;
  /** The date and time as the screen shows them: short, and with no year in the current year. */
  short: string;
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

/**
 * A date at the size the screen has room for: `Oct 8`, with the year (`Oct 8,
 * 2025`) only when it is not the current year, and with the time as a 24-hour
 * clock (`Oct 8 9:57`) when `withTime` is set. `now` and `timeZone` decide what
 * the current year is and what the day is.
 */
function shortInstant(
  at: string,
  timeZone: string | undefined,
  now: Date,
  withTime: boolean,
  unknown: string,
): string {
  const instant = new Date(at);
  if (Number.isNaN(instant.getTime())) return unknown;
  const parts = (date: Date, options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat("en-US", { timeZone, ...options }).formatToParts(date);
  const part = (all: Intl.DateTimeFormatPart[], type: Intl.DateTimeFormatPartTypes) =>
    all.find((entry) => entry.type === type)?.value ?? "";

  const year = part(parts(instant, { year: "numeric" }), "year");
  const day = parts(instant, { month: "short", day: "numeric" })
    .map((entry) => entry.value)
    .join("");
  const dated = year === part(parts(now, { year: "numeric" }), "year") ? day : `${day}, ${year}`;
  if (!withTime) return dated;
  const clock = parts(instant, { hour: "numeric", minute: "2-digit", hourCycle: "h23" });
  return `${dated} ${Number(part(clock, "hour"))}:${part(clock, "minute")}`;
}

/** The date a record was heard in full, short: `Oct 8`. */
export function shortHeardOn(at: string, timeZone?: string, now: Date = new Date()): string {
  return shortInstant(at, timeZone, now, false, "Unknown date");
}

/** The date and time a track was played, short: `Oct 8 9:57`. */
export function shortPlayedAt(at: string, timeZone?: string, now: Date = new Date()): string {
  return shortInstant(at, timeZone, now, true, "Unknown time");
}

/** Maps what the backend reports to a UI state. */
export function stateFromAnswers(
  plays: PlayedTrack[],
  albums: HeardAlbumView[],
  timeZone?: string,
  now: Date = new Date(),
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
      short: shortHeardOn(album.completed_at, timeZone, now),
    })),
    plays: plays.map((play, index) => ({
      // The same track can be played twice at one instant: the position tells them apart.
      key: `${play.played_at}#${index}`,
      title: play.title === "" ? UNNAMED_TRACK : play.title,
      artists: play.artists.join(", "),
      at: play.played_at,
      when: formatPlayedAt(play.played_at, timeZone),
      short: shortPlayedAt(play.played_at, timeZone, now),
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
