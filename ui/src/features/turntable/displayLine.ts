import { describeFault, type FaultCode } from "./turntableState";

/** Row 2 while the first read of the turntable is under way. */
export const LOADING_TEXT = "Checking the turntable…";

/**
 * Row 2 with no record on the platter (row 1 says that the platter is empty).
 * Short enough to fit the row at 2x to 4x in both faces, so it never runs as a
 * marquee.
 */
export const IDLE_TEXT = "Put a record on.";

/** The phase of the turntable in words, and the clock when there is one. */
export interface PhaseLine {
  text: string;
  /** For example "1:06 of 15:00"; right-aligned beside the text. */
  time: string | null;
}

/** Everything that can take the display's second row. */
export interface DisplayLineSources {
  /** The turntable's own fault. */
  fault: FaultCode | null;
  /** The last volume request failed. */
  volumeFault: FaultCode | null;
  /** A refused action or a stopped turntable, already worded. */
  notice: string | null;
  phase: PhaseLine;
}

export type DisplayLine =
  /** A fault takes both rows: `title` is what happened (row 1), `text` what to do (row 2). */
  | { kind: "fault" | "volume"; title: string; text: string; explanation: string; urgent: boolean }
  | { kind: "notice"; text: string; urgent: true }
  | ({ kind: "phase" } & PhaseLine);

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

/** What a listener who cannot see the rows is told: a fault's full explanation, not its two short lines. */
export function spoken(line: DisplayLine): string {
  return "explanation" in line ? line.explanation : line.text;
}

/**
 * What the display says when something needs saying: the first of the
 * turntable fault, the volume failure, the notice and the phase line (the rest
 * wait). A fault or a volume failure also takes the first row (`title`); the
 * record's title comes back when it clears.
 */
export function displayLine({ fault, volumeFault, notice, phase }: DisplayLineSources): DisplayLine {
  if (fault) return { kind: "fault", ...faultLines(fault) };
  if (volumeFault) return { kind: "volume", ...faultLines(volumeFault) };
  if (notice) return { kind: "notice", text: notice, urgent: true };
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
