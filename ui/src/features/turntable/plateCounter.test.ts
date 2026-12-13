import { plateText, sideClock, spokenClock } from "./plateCounter";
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
    const state = record({ phase: "cued", side: 1 }, album([SIDE_MS, 400_000]));

    expect(text(state)).toBe("0:00/6:40");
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
