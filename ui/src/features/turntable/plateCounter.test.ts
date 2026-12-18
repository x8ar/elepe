import { inkWidth, plateLayout, plateText, sideClock, spokenClock, type SideClock } from "./plateCounter";
import { snapshot } from "./testFixtures";
import type { AlbumSidesView, TurntableViewState } from "./turntableState";

// The side counter on the plate (R2-D4): what it says in each state. Pure
// functions over the turntable's state and the clock; nothing is drawn here.

type RecordState = Extract<TurntableViewState, { kind: "record" }>;

const SIDE_MS = 15 * 60_000 + 8_000; // 15:08

const album = (durations: number[]): AlbumSidesView => ({
  album_id: "a1",
  title: "Alpha",
  artists: ["First Artist"],
  image_url: null,
  sides: durations.map((duration_ms, index) => ({
    label: String.fromCharCode(65 + index),
    disc: Math.floor(index / 2) + 1,
    blank: duration_ms === 0,
    duration_ms,
    tracks: duration_ms === 0 ? [] : [{ title: "One long track", duration_ms }],
  })),
});

const record = (
  over: Partial<RecordState["snapshot"]> = {},
  sides: AlbumSidesView | null = album([SIDE_MS, 400_000]),
  at = 0,
): RecordState => ({ kind: "record", snapshot: snapshot(over), at, sides, notice: null });

const playing = (sideMs: number, at = 1_000) =>
  record({ phase: "playing", side: 0, track: 0, track_ms: sideMs, side_ms: sideMs }, undefined, at);
const cued = () => record({ phase: "cued", side: 0, track: null, track_ms: null, side_ms: null });
const needleUp = (sideMs: number) =>
  record({ phase: "needle_up", side: 0, track: 0, track_ms: sideMs, side_ms: sideMs });
const runout = () => record({ phase: "runout", side: 0, track: 0, track_ms: null, side_ms: null });

const text = (state: TurntableViewState, now = 0) => plateText(sideClock(state, now));
const spoken = (state: TurntableViewState, now = 0) => spokenClock(sideClock(state, now));

describe("the plate counter has no clock", () => {
  it.each<[string, TurntableViewState]>([
    ["no record", { kind: "idle", notice: null }],
    ["loading", { kind: "loading" }],
    ["stopped", { kind: "stopped", message: "It stopped." }],
    ["error", { kind: "error", message: "It failed.", retryable: true }],
  ])("with %s", (_name, state) => {
    expect(sideClock(state, 0)).toBeNull();
    expect(plateText(null)).toBe("");
  });

  it("on a blank side", () => {
    const blank = record({ side: 1, phase: "cued" }, album([SIDE_MS, 0]));

    expect(sideClock(blank, 0)).toBeNull();
    expect(text(blank)).toBe("");
  });

  it("when the sides of the record are not known yet", () => {
    expect(sideClock(record({}, null), 0)).toBeNull();
    expect(sideClock(record({ phase: "cued" }, null), 0)).toBeNull();
  });

  it("when the record has no side up", () => {
    expect(sideClock(record({ side: null }), 0)).toBeNull();
  });

  it("says nothing aloud either", () => {
    expect(spokenClock(null)).toBe("");
  });
});

describe("what the counter says in each state", () => {
  it('shows "0:00/15:08" cued', () => {
    expect(sideClock(cued(), 0)).toEqual({ elapsedMs: 0, totalMs: SIDE_MS });
    expect(text(cued())).toBe("0:00/15:08");
  });

  it("shows the estimated elapsed time while playing and moves on with `now`", () => {
    const state = playing(17_000, 1_000);

    expect(text(state, 1_000)).toBe("0:17/15:08");
    expect(text(state, 2_000)).toBe("0:18/15:08");
    expect(text(state, 1_999)).toBe("0:17/15:08");
  });

  it("never passes the end of the side while playing", () => {
    const state = playing(SIDE_MS - 1_000, 0);

    expect(text(state, 60_000)).toBe("15:08/15:08");
  });

  it("shows the frozen position with the needle up, whatever the clock says", () => {
    const state = needleUp(125_000);

    expect(text(state, 0)).toBe("2:05/15:08");
    expect(text(state, 600_000)).toBe("2:05/15:08");
  });

  it("starts from 0:00 with the needle up before a position is known", () => {
    expect(text(record({ phase: "needle_up", side_ms: null, track_ms: null }))).toBe("0:00/15:08");
  });

  it("shows the whole side at the runout", () => {
    expect(text(runout())).toBe("15:08/15:08");
  });

  it("reads the side that is up, not the first", () => {
    const state = record({ phase: "cued", side: 1, track: 0, track_ms: 0, side_ms: 0 }, album([SIDE_MS, 400_000]));

    expect(text(state)).toBe("0:00/6:40");
  });
});

describe("the counter of a record cued on a track (R5-13)", () => {
  const TRACK_ONE_MS = 4 * 60_000 + 5_000; // 4:05
  const TRACK_TWO_MS = 6 * 60_000 + 30_000;
  const TRACK_THREE_MS = 11 * 60_000 + 11_000;
  const TOTAL_MS = TRACK_ONE_MS + TRACK_TWO_MS + TRACK_THREE_MS; // 21:46
  const tracks = [TRACK_ONE_MS, TRACK_TWO_MS, TRACK_THREE_MS].map((duration_ms, index) => ({
    title: `Track ${index + 1}`,
    duration_ms,
  }));
  const twoDiscs: AlbumSidesView = {
    ...album([TOTAL_MS, TOTAL_MS, TOTAL_MS, TOTAL_MS]),
    sides: [0, 1, 2, 3].map((index) => ({
      label: String.fromCharCode(65 + index),
      disc: Math.floor(index / 2) + 1,
      blank: false,
      duration_ms: TOTAL_MS,
      tracks,
    })),
  };
  // What the backend sends after "Move the needle to ...?": the track and its start in the side.
  const cuedOn = (track: number, side = 0, sides: AlbumSidesView = twoDiscs) =>
    record(
      {
        phase: "cued",
        side,
        track,
        track_ms: 0,
        side_ms: tracks.slice(0, track).reduce((sum, t) => sum + t.duration_ms, 0),
      },
      sides,
    );

  it("shows where the cued track starts, not 0:00", () => {
    const state = cuedOn(1);

    expect(sideClock(state, 0)).toEqual({ elapsedMs: TRACK_ONE_MS, totalMs: TOTAL_MS });
    expect(text(state)).toBe("4:05/21:46");
    expect(spoken(state)).toBe("4:05 of 21:46");
  });

  it("holds still whatever the clock says", () => {
    expect(text(cuedOn(1), 600_000)).toBe("4:05/21:46");
  });

  it("reads 0:00 when the record is cued at the start of the side, on the first track or none", () => {
    expect(text(cuedOn(0))).toBe("0:00/21:46");
    expect(text(cued())).toBe("0:00/15:08");
  });

  it("shows the start of the last track", () => {
    expect(text(cuedOn(2))).toBe("10:35/21:46");
    expect(spoken(cuedOn(2))).toBe("10:35 of 21:46");
  });

  it("reads the cued track of a later side and of the second disc", () => {
    expect(text(cuedOn(1, 1))).toBe("4:05/21:46");
    expect(text(cuedOn(2, 2))).toBe("10:35/21:46");
    expect(text(cuedOn(1, 3))).toBe("4:05/21:46");
  });

  it("never passes the end of the side", () => {
    const state = record({ phase: "cued", side_ms: TOTAL_MS + 5_000, track_ms: 0, track: 2 }, twoDiscs);

    expect(text(state)).toBe("21:46/21:46");
  });

  it("shows the elapsed time alone from a total of 100 minutes", () => {
    const long = album([100 * 60_000, 0]);
    const state = record({ phase: "cued", track: 1, track_ms: 0, side_ms: TRACK_ONE_MS }, long);

    expect(text(state)).toBe("4:05");
    expect(spoken(state)).toBe("4:05 of 100:00");
  });

  it("leaves the other states as they were", () => {
    expect(text(playing(17_000, 1_000), 1_000)).toBe("0:17/15:08");
    expect(text(needleUp(125_000))).toBe("2:05/15:08");
    expect(text(runout())).toBe("15:08/15:08");
  });
});

describe("how the time is written", () => {
  it("has no leading zero on the minutes and two digits on the seconds", () => {
    const state = playing(9 * 60_000 + 5_000, 0);

    expect(text(state, 0)).toBe("9:05/15:08");
  });

  it("shows the elapsed time alone from a total of 100 minutes", () => {
    const long = (sideMs: number) => record({ phase: "needle_up", side_ms: sideMs, track_ms: sideMs }, album([100 * 60_000, 0]));

    expect(text(long(125_000))).toBe("2:05");
    expect(text(record({ phase: "runout" }, album([100 * 60_000, 0])))).toBe("100:00");
    expect(text(record({ phase: "cued", side_ms: null, track_ms: null }, album([100 * 60_000 + 1_000, 0])))).toBe("0:00");
  });

  it("still shows both from a total of 99:59", () => {
    const state = record({ phase: "runout" }, album([99 * 60_000 + 59_000, 0]));

    expect(text(state)).toBe("99:59/99:59");
  });
});

describe("the spoken clock", () => {
  it('keeps today\'s wording with both numbers ("0:17 of 15:08") in every state', () => {
    expect(spoken(playing(17_000, 0), 0)).toBe("0:17 of 15:08");
    expect(spoken(cued())).toBe("0:00 of 15:08");
    expect(spoken(needleUp(125_000))).toBe("2:05 of 15:08");
    expect(spoken(runout())).toBe("15:08 of 15:08");
  });

  it("keeps both numbers at 100 minutes or more, where the plate shows the elapsed time alone", () => {
    const state = record({ phase: "needle_up", side_ms: 125_000, track_ms: 125_000 }, album([100 * 60_000, 0]));

    expect(text(state)).toBe("2:05");
    expect(spoken(state)).toBe("2:05 of 100:00");
  });
});

// Where the counter sits in the glass (R2-D4, decided 2026-12-13 after the live check): the text is laid
// out in a box as wide as the worst case of the side on the platter (its total written twice, "4:48/4:48",
// or the total-length elapsed time alone from 100 minutes), the box is centred in the 43 art px glass and
// the text is right-aligned in it, so the total never moves while the elapsed time grows. All in art px,
// glass columns counted from 0, ink only (the font's 1 px of air after the last glyph is not counted).

const GLASS = 43;
const minutes = (m: number, s = 0) => (m * 60 + s) * 1000;
const clockOf = (elapsedMs: number, totalMs: number): SideClock => ({ elapsedMs, totalMs });
/** The free columns at each end of the drawn text, left then right. */
const air = (clock: SideClock, glass = GLASS) => {
  const layout = plateLayout(clock, glass)!;
  const ink = inkWidth(plateText(clock));
  return [layout.textX, glass - layout.textX - ink] as const;
};

describe("how wide the counter is", () => {
  it("adds the glyph widths and a pixel of air between glyphs, none after the last", () => {
    expect(inkWidth("")).toBe(0);
    expect(inkWidth("8")).toBe(3);
    expect(inkWidth(":")).toBe(1);
    expect(inkWidth("/")).toBe(3);
    expect(inkWidth("0:17")).toBe(13);
    expect(inkWidth("4:48/4:48")).toBe(31);
    expect(inkWidth("15:08/15:08")).toBe(39);
    expect(inkWidth("100:00")).toBe(21);
  });
});

describe("the counter is centred in the glass", () => {
  it("has no layout without a clock", () => {
    expect(plateLayout(null)).toBeNull();
  });

  it('puts the worst case of a side under ten minutes 6 px in from each side ("4:48/4:48" is 31 px)', () => {
    expect(plateLayout(clockOf(minutes(4, 48), minutes(4, 48)))).toEqual({ boxX: 6, boxWidth: 31, textX: 6 });
  });

  it("keeps a side under ten minutes centred at every elapsed time", () => {
    const total = minutes(4, 48);

    for (const elapsed of [0, 999, 17_000, minutes(1), minutes(3, 59), total]) {
      const [left, right] = air(clockOf(elapsed, total));
      expect([elapsed, left]).toEqual([elapsed, right]);
    }
  });

  it("starts the worst case of a 15:08 side 2 px in from each side", () => {
    const worst = clockOf(minutes(15, 8), minutes(15, 8));

    expect(plateLayout(worst)).toEqual({ boxX: 2, boxWidth: 39, textX: 2 });
    expect(air(worst)).toEqual([2, 2]);
  });

  it("keeps the total's columns fixed from 0:00 to 15:08: the text always ends at glass column 40", () => {
    const total = minutes(15, 8);
    const ends = new Set<number>();
    const starts: number[] = [];

    for (const elapsed of [0, 17_000, minutes(1, 5), minutes(9, 59), minutes(10), minutes(14, 59), total]) {
      const clock = clockOf(elapsed, total);
      const { textX } = plateLayout(clock)!;
      starts.push(textX);
      ends.add(textX + inkWidth(plateText(clock)) - 1);
    }

    expect([...ends]).toEqual([40]);
    expect(starts[0]).toBe(6); // "0:00/15:08" is 35 px wide: 4 px short of the box, on the left
    expect(starts.at(-1)).toBe(2);
  });

  it("shows spare room on the left only while the elapsed time has fewer digits than the total", () => {
    const total = minutes(15, 8);
    const [leftAt959, rightAt959] = air(clockOf(minutes(9, 59), total));
    const [leftAt1000, rightAt1000] = air(clockOf(minutes(10), total));

    expect(leftAt959).toBe(rightAt959 + 4);
    expect(leftAt1000).toBe(rightAt1000);
  });

  it("puts the extra pixel on the right when the spare width is odd", () => {
    // A 42 px glass leaves 3 spare columns round a 39 px worst case: 1 on the left, 2 on the right.
    const worst = clockOf(minutes(15, 8), minutes(15, 8));

    expect(plateLayout(worst, 42)).toEqual({ boxX: 1, boxWidth: 39, textX: 1 });
    expect(air(worst, 42)).toEqual([1, 2]);
  });

  it("centres the elapsed time alone of a 100 minute side on its own worst case", () => {
    const total = minutes(100);

    expect(plateLayout(clockOf(minutes(100), total))).toEqual({ boxX: 11, boxWidth: 21, textX: 11 });
    // "2:05" is 13 px wide and ends where "100:00" ends
    expect(plateLayout(clockOf(125_000, total))).toEqual({ boxX: 11, boxWidth: 21, textX: 19 });
    expect(air(clockOf(minutes(100), total))).toEqual([11, 11]);
  });

  it("fits the glass for every side the plate can draw", () => {
    for (const total of [1_000, minutes(1), minutes(9, 59), minutes(10), minutes(99, 59), minutes(100), minutes(999, 59)]) {
      const { boxX, boxWidth, textX } = plateLayout(clockOf(total, total))!;

      expect(boxX, String(total)).toBeGreaterThanOrEqual(0);
      expect(boxX + boxWidth, String(total)).toBeLessThanOrEqual(GLASS);
      expect(textX, String(total)).toBe(boxX);
    }
  });

  it("leaves an even spare width for every side of the real plate, so the odd-pixel rule never fires there", () => {
    for (const total of [minutes(1), minutes(9, 59), minutes(10), minutes(99, 59), minutes(100), minutes(999, 59)]) {
      const { boxX, boxWidth } = plateLayout(clockOf(total, total))!;

      expect(GLASS - boxWidth - 2 * boxX, String(total)).toBe(0);
    }
  });
});
