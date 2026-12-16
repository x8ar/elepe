import { bayCover, layers, type Rect } from "../scene/layout";
import { DISC_SIZES, RECORD_SIZE, discBox } from "./recordSizes";

/**
 * The record's trips, as pure ticks at the 12 fps step clock (R2-D2 load, R2-D3 eject and disc change). A trip is
 * a list of `Trip`s, one per step; nothing here knows the engine, the scene or the clock. The numbers are the
 * prototype's measured plan (5.69a, with the growth widened to one smooth line of 14 ticks by R3-4): the counts below are floors, and the engine may hold the cover on the bay
 * longer while it waits for the record's data, but never run any step shorter.
 */

/** The steps of a trip, in ticks (the floors of 5.69a): the dither in and out, the cover to the bay, the hold, the disc out of the sleeve, grown to the platter and dropped. */
export const DIM_TICKS = 2;
export const COVER_TICKS = 8;
export const HOLD_TICKS = 3;
export const OUT_TICKS = 8;
export const GROW_TICKS = 14;
export const LAND_TICKS = 2;

/** A load: dim in, cover, hold, out, grow, landing and dim out. An eject is the same ticks in reverse. */
export const LOAD_TICKS = 2 * DIM_TICKS + COVER_TICKS + HOLD_TICKS + OUT_TICKS + GROW_TICKS + LAND_TICKS;
/** A disc change: lift, shrink and into the sleeve, then out, grow and landing (no cover trip, no dim, no hold). */
export const CHANGE_DISC_TICKS = 2 * (LAND_TICKS + GROW_TICKS + OUT_TICKS);

/** The disc in flight: its size (a `record-size` disc, or the record at 125), its box in whole art pixels, its shadow's offset and whether it is drawn over the cover. */
export interface TripDisc {
  size: number;
  box: Rect;
  /** How many art pixels below the disc its `ink` shadow falls: 0 while it comes out, 2 while it grows and travels, then 1 and 0. */
  shadow: 0 | 1 | 2;
  /** The disc is drawn over the cover (grow, landing) or behind it, so the sleeve's left edge clips it (out). */
  above: boolean;
}

/** One tick of a trip. */
export interface Trip {
  /** The dither over the device body: 0 none, 1 for 25 %, 2 for 50 %. */
  dim: 0 | 1 | 2;
  /** The moving cover's box in whole art pixels, or null when the trip draws none (the bay's own cover shows). */
  cover: Rect | null;
  /** The disc in flight, or null while it is in the sleeve or seated. */
  disc: TripDisc | null;
  /** The seated record's rings show. */
  rings: boolean;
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

/** A tick on the way: the dither at 50 %, the cover on the bay, nothing else drawn. */
function onBay(over: Partial<Trip> = {}): Trip {
  return { dim: 2, cover: copy(bayCover), disc: null, rings: false, away: true, ...over };
}

function flying(size: number, centre: { x: number; y: number }, shadow: 0 | 1 | 2, above: boolean): TripDisc {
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
 * The disc grown and carried to the platter (R3-4), one smooth line of 14 ticks over the cover at shadow 2. With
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
    return onBay({ disc: flying(size, centre, 2, true) });
  });
}

/** The record dropped on its seat: the shadow closes, 1 then 0. */
function landTicks(): Trip[] {
  return ([1, 0] as const).map((shadow) => onBay({ disc: flying(RECORD_SIZE, seat, shadow, true) }));
}

/**
 * A load, 31 ticks at least: dim in 2 (25 %, then 50 %) with the cover on `origin`, cover to the bay 8, hold 3,
 * out of the sleeve 8, grow and travel 6, landing 2 and dim out 2 (50 %, then 25 %), where the trip hands over to
 * the seated record and its rings and the bay's own cover. `origin` is the cover's rect at the crate
 * (`crateCoverRect`); everything is in whole art pixels.
 */
export function loadTrip(origin: Rect): Trip[] {
  const dimIn = ([1, 2] as const).map((dim): Trip => onBay({ dim, cover: copy(origin) }));
  const dimOut = ([2, 1] as const).map((dim): Trip => ({ dim, cover: null, disc: null, rings: true, away: false }));
  return [
    ...dimIn,
    ...coverTicks(origin),
    ...Array.from({ length: HOLD_TICKS }, () => onBay()),
    ...outTicks(),
    ...growTicks(),
    ...landTicks(),
    ...dimOut,
  ];
}

/** An eject: the same 31 ticks of the load in reverse, so the cover reaches `origin` on the last one. */
export function ejectTrip(origin: Rect): Trip[] {
  return loadTrip(origin).reverse();
}

/**
 * A disc change, 32 ticks: the eject's lift 2, shrink 6 and into the sleeve 8, then the load's out 8, grow 6 and
 * landing 2, with the cover staying on the bay, no dither and no hold. The disc is away from the first tick to the
 * last and the rings are off on all of them (the seated record's show from the tick after the landing, as on a load).
 */
export function changeDiscTrip(): Trip[] {
  const leaving = [...landTicks().reverse(), ...growTicks().reverse(), ...outTicks().reverse()];
  return [...leaving, ...outTicks(), ...growTicks(), ...landTicks()].map((tick): Trip => ({ ...tick, dim: 0 }));
}
