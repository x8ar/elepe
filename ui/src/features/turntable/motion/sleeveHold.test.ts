import { nextHold, type Hold, type HoldFacts } from "./sleeveHold";

/** A record on the platter, the sleeve in the bay, the deck drawn and no time limit passed. */
const facts = (over: Partial<HoldFacts> = {}): HoldFacts => ({
  onPlatter: true,
  wanted: false,
  sleeveOut: false,
  wasOut: false,
  shown: true,
  changingDisc: false,
  timedOut: false,
  ...over,
});

/** A sleeve on its way back to the bay. */
const moving = { sleeveOut: true, wasOut: true };
/** The record has left, and the deck is still drawn for it. */
const gone = { onPlatter: false };

describe("nextHold", () => {
  it.each<[string, Hold, Partial<HoldFacts>, Hold]>([
    ["nothing to wait for", "none", {}, "none"],
    ["the sleeve out with the record on", "none", { wanted: true, ...moving }, "none"],
    ["the record goes with the sleeve at rest", "none", { ...gone, wasOut: true }, "leaving"],
    ["the record goes with the sleeve moving or on step 0", "none", { ...gone, wasOut: true, sleeveOut: false }, "leaving"],
    ["the record goes with the sleeve in the bay", "none", gone, "none"],

    ["the sleeve is still on its way", "waiting", moving, "waiting"],
    ["taken back: the sleeve is opened again, no eject", "waiting", { wanted: true, ...moving }, "none"],
    ["the sleeve reaches the bay: the eject is due", "waiting", { wasOut: true }, "sent"],
    ["the record goes while waiting: no eject", "waiting", { ...gone, wasOut: true }, "leaving"],

    ["the eject has not answered", "sent", {}, "sent"],
    ["the record goes", "sent", gone, "leaving"],
    ["the sleeve is opened again", "sent", { wanted: true, sleeveOut: true }, "none"],
    ["the time limit ends", "sent", { timedOut: true }, "none"],
    ["the record goes as the limit ends", "sent", { ...gone, timedOut: true }, "leaving"],

    ["the trip runs", "leaving", gone, "leaving"],
    ["the engine is quiet: the deck lets the record go", "leaving", { ...gone, shown: false }, "none"],
    ["a record is on again", "leaving", {}, "none"],
    ["the time limit does not cut a trip", "leaving", { ...gone, timedOut: true }, "leaving"],

    ["another disc is chosen: the sleeve is on its way", "none", { changingDisc: true, ...moving }, "changing"],
    ["another disc, the answer with the sleeve just in the bay", "none", { changingDisc: true, wasOut: true }, "changing"],
    ["another disc with no sleeve out: the trip's own lines", "none", { changingDisc: true }, "none"],
    ["the disc change runs", "changing", { changingDisc: true }, "changing"],
    ["the time limit does not cut a disc change", "changing", { changingDisc: true, timedOut: true }, "changing"],
    ["the disc change is over, or never ran", "changing", {}, "none"],
    ["the sleeve is opened again", "changing", { changingDisc: true, wanted: true, ...moving }, "none"],
    ["the record goes during the disc change", "changing", { ...gone, changingDisc: true }, "leaving"],
  ])("%s: from %s", (_, hold, over, expected) => {
    expect(nextHold(hold, facts(over))).toBe(expected);
  });

  it("settles in one more step on the same facts", () => {
    for (const hold of ["none", "waiting", "sent", "leaving", "changing"] as const) {
      for (const onPlatter of [true, false]) {
        for (const [shown, changingDisc] of [[true, false], [false, false], [true, true]] as const) {
          const now = facts({ onPlatter, shown, changingDisc, wasOut: true });
          const once = nextHold(hold, now);
          // A second look is taken with what the first one saw as the last commit.
          const settled = { ...now, wasOut: now.sleeveOut };
          const twice = nextHold(once, settled);
          expect(nextHold(twice, settled)).toBe(twice);
        }
      }
    }
  });
});
