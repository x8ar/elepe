/**
 * The wait of the lines behind the sleeve back for the action that follows the sleeve and draws lines of its own: an
 * eject asked from the strip ("Put back") while the sleeve returns, or a record taken off from elsewhere while the
 * sleeve is out. Only those two hold them; a flip and a disc change draw no lines.
 */

/**
 * `none`: nothing to wait for. `waiting`: Put back was pressed and the sleeve is still out. `sent`: the eject was called
 * and the record is still on. `leaving`: the record is gone and its trip runs.
 */
export type Hold = "none" | "waiting" | "sent" | "leaving";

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
  /** The time the eject was given to take the record off has passed. */
  timedOut: boolean;
}

/**
 * The hold that follows `hold`. Every state that holds the lines with no sleeve out has a way out: `sent` by its time
 * limit, `leaving` when the deck lets the record go.
 */
export function nextHold(hold: Hold, { onPlatter, wanted, sleeveOut, wasOut, shown, timedOut }: HoldFacts): Hold {
  switch (hold) {
    case "none":
      return !onPlatter && wasOut ? "leaving" : "none";
    case "waiting":
      if (!onPlatter) return "leaving";
      if (wanted) return "none";
      return sleeveOut ? "waiting" : "sent";
    case "sent":
      if (!onPlatter) return "leaving";
      return wanted || timedOut ? "none" : "sent";
    case "leaving":
      return onPlatter || !shown ? "none" : "leaving";
  }
}
