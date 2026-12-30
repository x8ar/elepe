/**
 * The wait of the lines behind the sleeve back for the action that follows the sleeve and draws lines of its own: an
 * eject asked from the strip ("Put back") while the sleeve returns, a record taken off from elsewhere while the sleeve is
 * out, or a side of another disc chosen on the sleeve. A flip draws no lines, as the record turns in its own place.
 */

/**
 * `none`: nothing to wait for. `waiting`: Put back was pressed and the sleeve is still out. `sent`: the eject was called
 * and the record is still on. `leaving`: the record is gone and its trip runs. `changing`: a disc change waits for the
 * sleeve or runs.
 */
export type Hold = "none" | "waiting" | "sent" | "leaving" | "changing";

/** What a hold is told on each render. */
export interface HoldFacts {
  /** A record is on the platter. */
  onPlatter: boolean;
  /** The sleeve is asked to be open. */
  wanted: boolean;
  /** The sleeve is out of the bay. */
  sleeveOut: boolean;
  /** It was out in the last commit. */
  wasOut: boolean;
  /** The deck is still drawn for a record (`useShownRecord`): it lets go once the engine is quiet. */
  shown: boolean;
  /** The engine waits to change the disc or is at it. With the sleeve out no other trip runs with a record on. */
  changingDisc: boolean;
  /** The time the eject was given to take the record off has passed. */
  timedOut: boolean;
}

/**
 * The hold that follows `hold`. Every state that holds the lines with no sleeve out has a way out: `sent` by its time
 * limit, `leaving` when the deck lets the record go, `changing` when the engine is done with the disc change or drops it.
 */
export function nextHold(hold: Hold, { onPlatter, wanted, sleeveOut, wasOut, shown, changingDisc, timedOut }: HoldFacts): Hold {
  switch (hold) {
    case "none":
      if (!wasOut) return "none";
      if (!onPlatter) return "leaving";
      return changingDisc && !wanted ? "changing" : "none";
    case "waiting":
      if (!onPlatter) return "leaving";
      if (wanted) return "none";
      return sleeveOut ? "waiting" : "sent";
    case "sent":
      if (!onPlatter) return "leaving";
      return wanted || timedOut ? "none" : "sent";
    case "leaving":
      return onPlatter || !shown ? "none" : "leaving";
    case "changing":
      if (!onPlatter) return "leaving";
      return changingDisc && !wanted ? "changing" : "none";
  }
}
