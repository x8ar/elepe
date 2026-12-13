import { formatDuration } from "../shelf/format";
import { currentSide, estimatePosition, type TurntableViewState } from "./turntableState";

// The side counter on the plate (R2-D4): the position on the side, written
// "0:17/15:08". These are pure functions of the turntable's state and the
// clock; the plate component draws the text and the display no longer carries it.

/** Where the needle is on the side facing up, and how long the side is. */
export interface SideClock {
  elapsedMs: number;
  totalMs: number;
}

/**
 * From this total the two numbers no longer fit the plate's glass ("100:00/100:00"
 * is 47 art px of its 43), so the plate shows the elapsed time alone.
 */
const ELAPSED_ALONE_FROM_MS = 100 * 60_000;

/**
 * The clock of the side on the platter `now`, or null when the plate has
 * nothing to say: no record, a record whose sides are not known, a blank side.
 * Cued reads 0:00, playing the estimated position (it moves on with `now`,
 * capped at the end of the side), the needle up its frozen position, and the
 * runout the whole side.
 */
export function sideClock(state: TurntableViewState, now: number): SideClock | null {
  if (state.kind !== "record") return null;
  const { snapshot, sides, at } = state;
  const side = currentSide(sides, snapshot);
  if (!side || side.blank) return null;
  const totalMs = side.duration_ms;
  switch (snapshot.phase) {
    case "playing":
      return { elapsedMs: estimatePosition(snapshot, at, now, totalMs)?.sideMs ?? 0, totalMs };
    case "needle_up":
      return { elapsedMs: Math.min(snapshot.side_ms ?? 0, totalMs), totalMs };
    case "runout":
      return { elapsedMs: totalMs, totalMs };
    case "cued":
      return { elapsedMs: 0, totalMs };
    default:
      return null;
  }
}

/** What the plate draws: "0:17/15:08", the elapsed time alone for 100 minutes or more, nothing without a clock. */
export function plateText(clock: SideClock | null): string {
  if (!clock) return "";
  const elapsed = formatDuration(clock.elapsedMs);
  return clock.totalMs >= ELAPSED_ALONE_FROM_MS ? elapsed : `${elapsed}/${formatDuration(clock.totalMs)}`;
}

/** What assistive technology reads: both numbers in every state, "0:17 of 15:08". */
export function spokenClock(clock: SideClock | null): string {
  return clock ? `${formatDuration(clock.elapsedMs)} of ${formatDuration(clock.totalMs)}` : "";
}
