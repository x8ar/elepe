import type { LostSession } from "../auth/authState";
import { describeFault, type FaultCode } from "./turntableState";

/** Row 2 while the first read of the turntable is under way. */
export const LOADING_TEXT = "Checking the turntable…";

/**
 * Row 2 with no record on the platter (row 1 says that the platter is empty).
 * Short enough to fit the row at 2x to 4x in both faces, so it never runs as a
 * marquee.
 */
export const IDLE_TEXT = "Put a record on.";

/**
 * Row 2 with no record on the platter once the session has been checked and is not connected: there is no record to put
 * on yet. It fits the row at 2x to 4x in both faces, so it never runs as a marquee.
 */
export const CONNECT_FIRST_TEXT = "Connect to Spotify first.";

/**
 * Row 2 when a press needs the needle lifted first (R2-D7). A hint, not a fault:
 * it fits the row at 2x to 4x in both faces, so it never runs as a marquee.
 */
export const LIFT_FIRST_TEXT = "Lift the needle first.";

/** What the sleeve bay is described as while a side plays: the same words, with no full stop. */
export const LIFT_FIRST_DESCRIPTION = "Lift the needle first";

/**
 * Both rows while the connection is lost with a record on the platter: what happened, then the one thing on screen
 * that leads to a key that connects. Each row fits at 2x to 4x in both faces, so neither runs as a marquee.
 */
export const LOST_SESSION_ROWS: Record<LostSession, [string, string]> = {
  ended: ["Your login ended.", "Put the record back."],
  logged_out: ["You are logged out.", "Put the record back."],
  unknown_client_id: ["Set up Spotify again.", "Put the record back."],
};

/** The phase of the turntable in words. The side's clock is on the plate (R2-D4), not in row 2. */
export interface PhaseLine {
  text: string;
}

/** Everything that can take the display's second row. */
export interface DisplayLineSources {
  /** How the connection was lost, given only while a record is on the platter. */
  lost?: LostSession | null;
  /** The turntable's own fault. */
  fault: FaultCode | null;
  /** The last volume request failed. */
  volumeFault: FaultCode | null;
  /** A refused action or a stopped turntable, already worded. */
  notice: string | null;
  /** A pointer to the remedy for a press that cannot be served now; it clears itself (R2-D7). */
  hint: string | null;
  phase: PhaseLine;
}

export type DisplayLine =
  /** A lost connection takes both rows. */
  | { kind: "session"; title: string; text: string; explanation: string; urgent: boolean }
  /** A fault takes both rows: `title` is what happened (row 1), `text` what to do (row 2). */
  | { kind: "fault" | "volume"; title: string; text: string; explanation: string; urgent: boolean }
  | { kind: "notice"; text: string; urgent: boolean }
  | ({ kind: "phase" } & PhaseLine);

/** What takes both rows and is no failure: Spotify asks to wait, or the listener logged out. */
const NOT_FAILURES: ReadonlySet<string> = new Set([
  describeFault("rate_limited").message,
  describeFault("quota_exceeded").message,
  LOST_SESSION_ROWS.logged_out[0],
]);

/** Whether a line tells that something failed: not a wait, nor a hint, which is a polite notice, nor the phase. */
export function isError(line: DisplayLine): boolean {
  if ("title" in line) return !NOT_FAILURES.has(line.title);
  return line.kind === "notice" && line.urgent;
}

/** A fault in two lines: what happened, then what to do about it. */
function faultLines(fault: FaultCode): {
  title: string;
  text: string;
  explanation: string;
  urgent: boolean;
} {
  const { message, todo, explanation, urgent } = describeFault(fault);
  return { title: message, text: todo, explanation, urgent };
}

/** The faults that report on a pause, not on what the listener has just asked for. */
const PAUSE_FAULTS: ReadonlySet<FaultCode> = new Set(["pause_will_retry", "pause_given_up"]);

/** What a listener who cannot see the rows is told: a fault's full explanation, not its two short lines. */
export function spoken(line: DisplayLine): string {
  return "explanation" in line ? line.explanation : line.text;
}

/**
 * What the display says when something needs saying: the first of a lost
 * connection, the turntable fault, the volume failure, the notice, the hint and the phase line
 * (the rest wait). A fault about a pause that did not arrive stands behind the
 * volume failure and the notice, which answer the listener's own press. A hint
 * is polite where a notice is urgent. A fault or a volume failure also takes
 * the first row (`title`); the record's title comes back when it clears.
 */
export function displayLine({
  lost,
  fault,
  volumeFault,
  notice,
  hint,
  phase,
}: DisplayLineSources): DisplayLine {
  if (lost) {
    const [title, text] = LOST_SESSION_ROWS[lost];
    return { kind: "session", title, text, explanation: `${title} ${text}`, urgent: true };
  }
  const own = fault !== null && !PAUSE_FAULTS.has(fault);
  if (own) return { kind: "fault", ...faultLines(fault) };
  if (volumeFault) return { kind: "volume", ...faultLines(volumeFault) };
  if (notice) return { kind: "notice", text: notice, urgent: true };
  if (fault) return { kind: "fault", ...faultLines(fault) };
  if (hint) return { kind: "notice", text: hint, urgent: false };
  return { kind: "phase", ...phase };
}

/** What the first row of the display is about: a record on the platter, if any. */
export interface TitleRecord {
  album: { title: string; artists: string[] } | null;
  /** The title of the track playing now, while a side plays. */
  playing: string | null;
}

/**
 * The first row of the display: the track title while playing, else the album
 * title and its artists; with no record, the heading text.
 */
export function titleLine(heading: string, record: TitleRecord | null): string {
  if (!record) return heading;
  if (record.playing !== null) return record.playing;
  if (!record.album) return "A record is on the platter.";
  const { title, artists } = record.album;
  return artists.length === 0 ? title : `${title} - ${artists.join(", ")}`;
}
