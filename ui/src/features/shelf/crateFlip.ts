/**
 * The frames of one crate flip, variant A of the approved prototype `60-crate.gif` (R2-D1). A flip is six ticks of the shared
 * 12 fps loop (0.5 s). One sleeve moves, vertically only, clipped from the bottom at the crate's front lip, the ledge's
 * top row, and never scaled: only its top changes. In a "next" flip the front sleeve, the one that LEAVES, drops behind the
 * lip and reveals the sleeve that ARRIVES, which is already in place under it. In a "previous" flip the sleeve that arrives
 * rises over the one that was current, which stays in place: the exact reverse of "next", frame for frame. The title is the
 * leaving album's on every frame but the last.
 *
 * Pure arithmetic over the cover's size: no clock, no DOM.
 */

/** The ticks of one flip. A floor: the prototype holds each of its six steps for one tick, and so does the real flip. */
export const FLIP_FRAMES = 6;

/** The side of the cover picture in the prototype, in art pixels (the 110 px button less its 1 px edge on each side). */
export const PROTOTYPE_PICTURE = 108;

/**
 * How far the front sleeve's top is below the cover button's top on each tick of a "next" flip in the prototype, in art
 * pixels (read from the gif's pixels and its generator's `ease`): a slow, fast, slow curve of steps 10, 18, 24, 24, 20, 12.
 * On the last tick only the sleeve's top three rows show: its edge, its highlight and a row of its picture.
 */
export const PROTOTYPE_DROPS = [10, 28, 52, 76, 96, 108] as const;

export type FlipDirection = "next" | "previous";

/** Which of the two albums of a flip: the one that was on show, and the one the crate is going to. */
export type FlipAlbum = "leaving" | "arriving";

export interface FlipFrame {
  /** The album whose sleeve moves on this tick. */
  moving: FlipAlbum;
  /** The album whose cover is in the cover button, in place, under the moving sleeve. */
  under: FlipAlbum;
  /** How far the moving sleeve's top is below the cover button's top, in whole art pixels. */
  drop: number;
  /** Whose title is on show: the leaving album's until the last tick, then the arriving album's. */
  title: FlipAlbum;
}

/**
 * The six frames of a flip in `direction`, for a cover picture `picture` art pixels square. The prototype's drops are for
 * 108 px; at the other sizes (88, 104 and 84 px) they are scaled by `picture / 108` and rounded to whole art pixels, which
 * keeps the last drop at the picture's side, so that three rows always show, and the steps strictly increasing.
 */
export function crateFlip(direction: FlipDirection, picture: number): FlipFrame[] {
  const drops = PROTOTYPE_DROPS.map((drop) => Math.round((drop * picture) / PROTOTYPE_PICTURE));
  const ordered = direction === "next" ? drops : drops.reverse();
  return ordered.map((drop, index) => ({
    moving: direction === "next" ? "leaving" : "arriving",
    under: direction === "next" ? "arriving" : "leaving",
    drop,
    title: index === FLIP_FRAMES - 1 ? "arriving" : "leaving",
  }));
}
