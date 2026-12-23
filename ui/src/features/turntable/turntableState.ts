import type { AlbumSidesView } from "../../ipc/bindings/AlbumSidesView";
import type { FaultCode } from "../../ipc/bindings/FaultCode";
import type { IpcError } from "../../ipc/bindings/IpcError";
import type { SideTrack } from "../../ipc/bindings/SideTrack";
import type { SideView } from "../../ipc/bindings/SideView";
import type { TurntableSnapshot } from "../../ipc/bindings/TurntableSnapshot";

export type { AlbumSidesView, FaultCode, SideTrack, SideView, TurntableSnapshot };

/** A failure worth telling the listener about. */
export interface Problem {
  message: string;
  retryable: boolean;
}

/** Every state the turntable area can be in. Rust is the source of truth. */
export type TurntableViewState =
  | { kind: "loading" }
  | { kind: "stopped"; message: string }
  | { kind: "error"; message: string; retryable: boolean }
  | {
      kind: "idle";
      notice: Problem | null;
      /** What there is still to tell with no record on: a pause that did not arrive. */
      fault?: FaultCode;
    }
  | {
      kind: "record";
      snapshot: TurntableSnapshot;
      /** When the snapshot arrived, on the same clock as `estimatePosition`'s `now`. */
      at: number;
      /** The record's sides, once known; the turntable still works without them. */
      sides: AlbumSidesView | null;
      notice: Problem | null;
    };

/** What to tell the listener about a fault, and what they can do about it. */
export interface FaultCopy {
  /** What happened, short enough for one row of the display. */
  message: string;
  /** What to do about it, short enough for one row of the display. */
  todo: string;
  /** The whole explanation, for a listener who cannot see the display: what the fault said before it was shortened. */
  explanation: string;
  /** Urgent faults interrupt assistive technology; the rest are announced politely. */
  urgent: boolean;
}

export interface Position {
  sideMs: number;
  trackMs: number;
}

const SESSION_ENDED: Problem = {
  message: "Your Spotify session ended. Connect to Spotify again to keep listening.",
  retryable: false,
};

/**
 * Maps a snapshot from the backend to a UI state. The sides and a notice carry
 * over while they still apply: the sides while the same record stays on the
 * platter, a notice until the turntable moves to another phase.
 */
export function stateFromSnapshot(
  previous: TurntableViewState,
  snapshot: TurntableSnapshot,
  at: number,
): TurntableViewState {
  const sameRecord = previous.kind === "record" && previous.snapshot.album_id === snapshot.album_id;
  const samePhase =
    (previous.kind === "idle" && snapshot.phase === "idle") ||
    (previous.kind === "record" && previous.snapshot.phase === snapshot.phase);
  const notice = samePhase && "notice" in previous ? previous.notice : null;

  if (snapshot.phase === "idle") {
    return snapshot.fault === null
      ? { kind: "idle", notice }
      : { kind: "idle", notice, fault: snapshot.fault };
  }
  return {
    kind: "record",
    snapshot,
    at,
    sides: sameRecord ? previous.sides : null,
    notice,
  };
}

/**
 * Maps a failed command to a UI state. A refused action keeps what is shown
 * and adds a notice; a turntable that has stopped replaces everything; a
 * first read that fails becomes an error with a retry.
 */
export function stateFromFailure(state: TurntableViewState, error: IpcError): TurntableViewState {
  if (error.code === "TURNTABLE_STOPPED") return { kind: "stopped", message: error.message };
  const problem: Problem =
    error.code === "LOGGED_OUT"
      ? SESSION_ENDED
      : { message: error.message, retryable: error.retryable };
  if (state.kind === "idle" || state.kind === "record") return { ...state, notice: problem };
  return { kind: "error", ...problem };
}

/** Attaches the sides to the record on the platter, if it is the one they belong to. */
export function withSides(
  state: TurntableViewState,
  albumId: string,
  sides: AlbumSidesView,
): TurntableViewState {
  if (state.kind !== "record" || state.snapshot.album_id !== albumId) return state;
  return { ...state, sides };
}

/** What is told of a side that Spotify went on playing, to a listener who cannot see the display. */
const NOT_STOPPED =
  "Spotify did not stop the side, so the music may still be playing. You can pause it in Spotify.";

/**
 * What each fault says, in two lines of the display: what happened (row 1) and
 * what to do (row 2). Each is short enough to fit a row in both faces at every
 * scale, so neither moves; the longer explanations were cut for that and are
 * kept whole in `explanation`, which only assistive technology is given.
 */
const FAULTS: Record<FaultCode, FaultCopy> = {
  no_device: {
    message: "Spotify is not open.",
    todo: "Open it, then retry.",
    explanation:
      "Spotify is not open on this computer, so there is nothing to play on. Open the Spotify app, then drop the needle again.",
    urgent: true,
  },
  premium_required: {
    message: "Premium is required.",
    todo: "Upgrade, then retry.",
    explanation:
      "Spotify Premium is required to play records from Elepé. Spotify only lets Premium accounts be controlled this way. Upgrade your account, then drop the needle again.",
    urgent: true,
  },
  logged_out: {
    message: "Your session ended.",
    todo: "Connect again.",
    explanation: "Your Spotify session ended. Connect to Spotify again, then drop the needle.",
    urgent: true,
  },
  rate_limited: {
    message: "Too many requests.",
    todo: "Wait a moment.",
    explanation:
      "Spotify asked Elepé to slow down. Wait a moment before the next action. The record is not affected.",
    urgent: false,
  },
  quota_exceeded: {
    message: "Request limit reached.",
    todo: "Try again later.",
    explanation:
      "Elepé has used up its Spotify request quota for now. The side keeps playing and the runout is still watched, but the position may be less exact.",
    urgent: false,
  },
  unreachable: {
    message: "Spotify is unreachable.",
    todo: "Check your connection.",
    explanation:
      "Spotify could not be reached. Check your internet connection, then drop the needle again.",
    urgent: true,
  },
  unexpected: {
    message: "Something went wrong.",
    todo: "Drop the needle again.",
    explanation:
      "Something went wrong with the player. Drop the needle again. If it keeps happening, put the record back in its sleeve and restart Elepé.",
    urgent: true,
  },
  pause_will_retry: {
    message: "Spotify did not pause.",
    todo: "Elepé will try again.",
    explanation: `${NOT_STOPPED} Elepé will try again.`,
    urgent: false,
  },
  pause_given_up: {
    message: "Spotify did not pause.",
    todo: "Pause it in Spotify.",
    explanation: NOT_STOPPED,
    urgent: false,
  },
};

/** What to say about a fault, and what the listener can do about it. */
export function describeFault(fault: FaultCode): FaultCopy {
  return FAULTS[fault];
}

/** The side facing up, if the sides are known and the index is valid. */
export function currentSide(
  sides: AlbumSidesView | null,
  snapshot: TurntableSnapshot,
): SideView | null {
  if (!sides || snapshot.side === null) return null;
  return sides.sides[snapshot.side] ?? null;
}

/** The label of the side facing up: from the sides when known, else its letter. */
export function sideLabel(
  sides: AlbumSidesView | null,
  snapshot: TurntableSnapshot,
): string | null {
  if (snapshot.side === null) return null;
  return currentSide(sides, snapshot)?.label ?? String.fromCharCode(65 + snapshot.side);
}

/** The track after the one under the needle, if the side has one. */
export function trackAfter(side: SideView | null, trackIndex: number | null): SideTrack | null {
  if (!side || trackIndex === null) return null;
  return side.tracks[trackIndex + 1] ?? null;
}

/**
 * Where the needle is `now`: the snapshot's position plus the time since it
 * arrived while the record plays, capped at the end of the side. `at` and
 * `now` are on the same clock. Null before the needle has been dropped.
 */
export function estimatePosition(
  snapshot: TurntableSnapshot,
  at: number,
  now: number,
  sideDurationMs: number | null,
): Position | null {
  if (snapshot.side_ms === null || snapshot.track_ms === null) return null;
  const elapsed = snapshot.phase === "playing" ? Math.max(0, now - at) : 0;
  const sideMs = snapshot.side_ms + elapsed;
  return {
    sideMs: sideDurationMs === null ? sideMs : Math.min(sideMs, sideDurationMs),
    trackMs: snapshot.track_ms + elapsed,
  };
}

/** The fraction of a side already played, between 0 and 1. */
export function sideProgress(sideMs: number, durationMs: number): number {
  if (durationMs <= 0) return 0;
  return Math.min(1, Math.max(0, sideMs / durationMs));
}

/** What flipping the record puts on the platter. */
export interface FlipTarget {
  label: string;
  /** True when the next side is on the same disc, so the record is turned over. */
  sameDisc: boolean;
}

/** The 1-based disc of a side, as the backend counts it: two sides to a disc. */
export const discOf = (index: number) => Math.floor(index / 2) + 1;

/**
 * The side a flip would put on the platter: the next side that can be played,
 * or none after the last one. Without the sides it reasons from the index
 * alone, and the backend still refuses a flip it cannot do.
 */
export function flipTarget(
  sides: AlbumSidesView | null,
  snapshot: TurntableSnapshot,
): FlipTarget | null {
  const from = snapshot.side;
  if (from === null) return null;
  if (!sides) {
    const next = from + 1;
    return {
      label: String.fromCharCode(65 + next),
      sameDisc: discOf(next) === discOf(from),
    };
  }
  const next = sides.sides.findIndex((side, index) => index > from && !side.blank);
  const target = sides.sides[next];
  const current = sides.sides[from];
  if (!target || !current) return null;
  return { label: target.label, sameDisc: target.disc === current.disc };
}
