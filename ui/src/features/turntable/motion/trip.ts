import { bayCover, layers, type Rect } from "../scene/layout";
import { DISC_SIZES, RECORD_SIZE, discBox } from "./recordSizes";

/**
 * The record's trips, as pure ticks at the 12 fps step clock (R2-D2 load, R2-D3 eject and disc change). A trip is
 * a list of `Trip`s, one per step; nothing here knows the engine, the scene or the clock. The numbers are the
 * prototype's measured plan (5.69a, with the growth widened to one smooth line of 14 ticks by R3-4): the counts below are floors, and the engine may hold the cover on the bay
 * longer while it waits for the record's data, but never run any step shorter.
 */

/**
 * The steps of a trip, in ticks (the floors of 5.69a, with the dither widened to six levels each way by R3-3): the
 * dither in and out, the cover to the bay, the hold, the disc out of the sleeve, grown to the platter and dropped.
 */
export const DIM_TICKS = 6;
export const COVER_TICKS = 8;
export const HOLD_TICKS = 3;
export const OUT_TICKS = 8;
export const GROW_TICKS = 14;
export const LAND_TICKS = 2;

/** A load, 47 ticks: dim in, cover, hold, out, grow, landing and dim out. An eject is the same ticks in reverse. */
export const LOAD_TICKS = 2 * DIM_TICKS + COVER_TICKS + HOLD_TICKS + OUT_TICKS + GROW_TICKS + LAND_TICKS;
/** A disc change, 60 ticks: dim in, lift, shrink and into the sleeve, then out, grow, landing and dim out (no cover trip, no hold). */
export const CHANGE_DISC_TICKS = 2 * (DIM_TICKS + LAND_TICKS + GROW_TICKS + OUT_TICKS);

/** The disc in flight: its size (a `record-size` disc, or the record at 125), its box in whole art pixels, its shadow's offset and whether it is drawn over the cover. */
export interface TripDisc {
  size: number;
  box: Rect;
  /** How many art pixels below the disc its shadow falls (R5-10): 0 while it comes out, 1 while it grows and travels and on the first landing tick, then 0. */
  shadow: 0 | 1;
  /** The disc is drawn over the cover (grow, landing) or behind it, so the sleeve's left edge clips it (out). */
  above: boolean;
}

/**
 * The dim's level on each tick of the dim in and the dim out (R3-3: 1, 3, 4, 5, 7 and 8, and 7, 5, 4, 3, 1 and 0), the
 * shelf's (13, 11, 8, 5, 3 and 0) and the level the dim holds while the record is away. R5-7: the ticks and the levels are
 * kept, but a level above 0 only means the dim is drawn, as one full picture (there is no fade). R5-9: the shelf is drawn
 * whole from `SHELF_SHOWN_FROM` up (11, 13 and 16) and hidden whole below it, so it comes in two ticks before the lines
 * leave in an eject and stays two ticks after they arrive in a load (no dissolve).
 */
const DIM_IN = [1, 3, 4, 5, 7, 8] as const;
const SHELF_IN = [13, 11, 8, 5, 3, 0] as const;
const DIM_OUT = [7, 5, 4, 3, 1, 0] as const;
const DIM_HELD = 8;

/** The dim level from which a trip's lines are whole: the lines behind the sleeve back hand over to them there. */
export const DIM_WHOLE_FROM = 3;

/** The lowest shelf level at which the panel is drawn, whole (R5-9): 11, 13 and 16 draw it, every level below hides it. */
export const SHELF_SHOWN_FROM = 11;

/** One tick of a trip. */
export interface Trip {
  /** The dim over the device body: 0 none, any level above 0 draws the whole dim (R5-7), at its tick's level. */
  dim: number;
  /** The shelf panel's level: drawn whole from `SHELF_SHOWN_FROM` (11, 13 and 16), below it hidden whole (R5-9), 0 hidden and not laid out. */
  shelf: number;
  /** The moving cover's box in whole art pixels, drawn with the crate cover's 1 px border inside its box on every tick (R5-9), or null when the trip draws none (the bay's own cover shows). */
  cover: Rect | null;
  /** The disc in flight, or null while it is in the sleeve or seated. */
  disc: TripDisc | null;
  /** The disc is off the platter: the seated record is hidden and the platter mat shows. */
  away: boolean;
}

const smoothstep = (t: number): number => t * t * (3 - 2 * t);
const mix = (from: number, to: number, t: number): number => from + (to - from) * t;

/**
 * The sleeve-size disc, the first of the sheet, and the size each of the 14 grow ticks draws (R3-4): the twelve sizes of
 * the sheet, then the record on the last two ticks. The plan's 83 and 124 are not sizes (their label rings would be
 * between neighbours), so tick 1 holds 82 and tick 13 is already 125, each within 1 px of 82 + 43 x smoothstep(i / 14).
 */
const SLEEVE = DISC_SIZES[0];
const GROW_SIZES = [...DISC_SIZES, RECORD_SIZE, RECORD_SIZE];

/** The middle of the cover in the bay, and the middle of the record where it seats. */
const bayMiddle = { x: bayCover.x + bayCover.w / 2, y: bayCover.y + bayCover.h / 2 };
const seat = { x: layers.record.x + layers.record.w / 2, y: layers.record.y + layers.record.h / 2 };

const copy = (rect: Rect): Rect => ({ x: rect.x, y: rect.y, w: rect.w, h: rect.h });

/** A tick on the way: the dither held, the shelf gone, the cover on the bay, nothing else drawn. */
function onBay(over: Partial<Trip> = {}): Trip {
  return { dim: DIM_HELD, shelf: 0, cover: copy(bayCover), disc: null, away: true, ...over };
}

function flying(size: number, centre: { x: number; y: number }, shadow: 0 | 1, above: boolean): TripDisc {
  return { size, box: discBox(size, centre), shadow, above };
}

/** The cover from the crate to the bay: smoothstep of i over 8 on x, y and side, whole art pixels, the 8th exactly the bay. */
function coverTicks(origin: Rect): Trip[] {
  return Array.from({ length: COVER_TICKS }, (_, k) => {
    const t = smoothstep((k + 1) / COVER_TICKS);
    const cover = {
      x: Math.round(mix(origin.x, bayCover.x, t)),
      y: Math.round(mix(origin.y, bayCover.y, t)),
      w: Math.round(mix(origin.w, bayCover.w, t)),
      h: Math.round(mix(origin.h, bayCover.h, t)),
    };
    return onBay({ cover });
  });
}

/** The disc out of the sleeve: size 82, left from fully under the cover to just clear of its left edge, behind the cover, no shadow. */
function outTicks(): Trip[] {
  return Array.from({ length: OUT_TICKS }, (_, k) =>
    onBay({ disc: flying(SLEEVE, { x: bayMiddle.x - (SLEEVE * (k + 1)) / OUT_TICKS, y: bayMiddle.y }, 0, false) }),
  );
}

/** How far the path dips left of the straight smoothstep in x: the table's 62 (the box's left falls to 11 and rises again). */
const X_DIP = 62;

/**
 * The disc grown and carried to the platter (R3-4), one smooth line of 14 ticks over the cover at shadow 1 (R5-10). With
 * t = i / 14 and h = smoothstep(t) the middle is x = 63 + 15.5 h - 62 (t^3 - 2 t^2 + t) and y = 250 - 117.5 h: from
 * the sleeve's left side (63, 250) to the record's middle (78.5, 132.5). The x term in t falls to a box left of 11 and
 * then rises with no step back, so the path has no jitter. No step moves the middle by more than 13.5 px.
 */
function growTicks(): Trip[] {
  const from = { x: bayMiddle.x - SLEEVE, y: bayMiddle.y };
  return GROW_SIZES.map((size, k) => {
    const t = (k + 1) / GROW_TICKS;
    const h = smoothstep(t);
    const centre = {
      x: mix(from.x, seat.x, h) - X_DIP * (t ** 3 - 2 * t ** 2 + t),
      y: mix(from.y, seat.y, h),
    };
    return onBay({ disc: flying(size, centre, 1, true) });
  });
}

/** The record dropped on its seat: the shadow closes, 1 then 0. */
function landTicks(): Trip[] {
  return ([1, 0] as const).map((shadow) => onBay({ disc: flying(RECORD_SIZE, seat, shadow, true) }));
}

/** The dim out, 6 ticks: the lines go with the record seated and the cover the bay's own, drawn above them to the last tick. */
function dimOutTicks(): Trip[] {
  return DIM_OUT.map(
    (dim): Trip => ({ dim, shelf: 0, cover: copy(bayCover), disc: flying(RECORD_SIZE, seat, 0, true), away: false }),
  );
}

/**
 * A load, 47 ticks at least (R3-3): dim in 6 (levels 1, 3, 4, 5, 7 and 8 of 16, the shelf drawn at 13 and 11 and hidden whole at 8,
 * 5, 3 and 0) with the cover on `origin`, cover to the bay 8, hold 3, out of the sleeve 8, grow and travel 14, landing 2
 * and dim out 6 (7, 5, 4, 3, 1 and 0), where the record is seated and the cover is the bay's own, drawn by the trip
 * above the dither to the last tick, so the hand-off to the scene changes no pixel. The cover has the crate cover's
 * border inside its box on every tick (R5-9), as the bay's has. `origin` is the cover's rect at the crate (`crateCoverRect`); everything is in whole
 * art pixels.
 */
export function loadTrip(origin: Rect): Trip[] {
  const dimIn = DIM_IN.map((dim, k): Trip => onBay({ dim, shelf: SHELF_IN[k]!, cover: copy(origin) }));
  return [
    ...dimIn,
    ...coverTicks(origin),
    ...Array.from({ length: HOLD_TICKS }, () => onBay()),
    ...outTicks(),
    ...growTicks(),
    ...landTicks(),
    ...dimOutTicks(),
  ];
}

/** An eject: the same 47 ticks of the load in reverse, so the cover reaches `origin` on the last one. */
export function ejectTrip(origin: Rect): Trip[] {
  return loadTrip(origin).reverse();
}

/**
 * A disc change, 60 ticks: the reverse of the load's ticks 18 to 47 (dim in 6, lift 2, shrink 14 and into the sleeve 8),
 * then ticks 18 to 47 (out 8, grow 14, landing 2 and dim out 6), with the cover staying on the bay, no shelf and no hold.
 * The lines are whole for as long as a disc is in flight, as in a load and an eject. The disc is away for the 48 ticks
 * between the two dims, and carries its side's rings on all of them (R3-1).
 */
export function changeDiscTrip(): Trip[] {
  const arriving = () => [...outTicks(), ...growTicks(), ...landTicks(), ...dimOutTicks()];
  return [...arriving().reverse(), ...arriving()];
}
