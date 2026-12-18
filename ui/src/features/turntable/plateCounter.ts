import { formatDuration } from "../shelf/format";
import { layers } from "./scene/layout";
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
 * Playing reads the estimated position (it moves on with `now`, capped at the
 * end of the side), the needle up its frozen position, and the runout the whole
 * side. Cued reads where the cued track starts (R5-13): the backend places the
 * snapshot's position on that start, 0 with no track cued, and it holds still.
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
    case "cued":
      return { elapsedMs: Math.min(snapshot.side_ms ?? 0, totalMs), totalMs };
    case "runout":
      return { elapsedMs: totalMs, totalMs };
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

/**
 * What each glyph of the plate font advances, in art px: its width and 1 px of air
 * (`plate-font.mjs`: advance = (width + 1) x 100 units). The digits are 3 wide, ":" 1
 * and "/" 3. `bounds.test.ts` holds this table to the committed font.
 */
const ADVANCE: Readonly<Record<string, number>> = { ":": 2, "/": 4 };
const DIGIT_ADVANCE = 4;

/**
 * The width of a string in the plate font, in art px, the lit pixels only: every
 * glyph advances by its width and 1 px of air, and the air after the last glyph is
 * not ink.
 */
export function inkWidth(text: string): number {
  const advance = [...text].reduce((sum, char) => sum + (ADVANCE[char] ?? DIGIT_ADVANCE), 0);
  return Math.max(0, advance - 1);
}

/** The width of the plate's glass in art px: the `speedPlate` rect less its outline (1 px left, 2 right). */
export const PLATE_GLASS_WIDTH = layers.speedPlate.w - 3;

/** Where the counter's text starts in the glass, in art px counted from glass column 0. */
export interface PlateLayout {
  /** The first column of the box the text is laid out in: the width of the side's worst case. */
  boxX: number;
  /** That worst case's width: the total written twice ("4:48/4:48"), or the total-length elapsed time alone. */
  boxWidth: number;
  /** The first lit column of the text, right-aligned in the box. */
  textX: number;
}

/**
 * Where to draw the counter (R2-D4, decided 2026-12-13 after the live check). The text
 * is laid out in a box as wide as the worst case of the side on the platter, `plateText`
 * of its total as the elapsed time ("4:48/4:48", or "100:00" alone from 100 minutes);
 * the box is centred in the glass, whole art px, and the extra pixel of an odd spare
 * width goes on the right; and the text is right-aligned in the box, so the total never
 * moves while the elapsed time grows. A side under ten minutes is centred at every
 * elapsed time; a longer one is centred from the moment the elapsed time has as many
 * digits as the total and only shows spare room on the left before that. Null without a
 * clock.
 */
export function plateLayout(clock: SideClock | null, glassWidth: number = PLATE_GLASS_WIDTH): PlateLayout | null {
  if (!clock) return null;
  const boxWidth = Math.max(
    inkWidth(plateText({ elapsedMs: clock.totalMs, totalMs: clock.totalMs })),
    inkWidth(plateText(clock)),
  );
  const boxX = Math.floor((glassWidth - boxWidth) / 2);
  return { boxX, boxWidth, textX: boxX + boxWidth - inkWidth(plateText(clock)) };
}
