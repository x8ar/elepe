import type { HeardAlbumView } from "../../ipc/bindings/HeardAlbumView";
import type { IpcError } from "../../ipc/bindings/IpcError";
import type { Phase } from "../../ipc/bindings/Phase";
import type { PlayedTrack } from "../../ipc/bindings/PlayedTrack";
import {
  formatHeardOn,
  formatPlayedAt,
  returnedToIdle,
  shortHeardOn,
  shortPlayedAt,
  stateFromAnswers,
  stateFromFailure,
  UNNAMED_ALBUM,
  UNNAMED_TRACK,
  type HistoryViewState,
} from "./historyState";

const album = (over: Partial<HeardAlbumView> = {}): HeardAlbumView => ({
  album_id: "a1",
  title: "Alpha",
  artists: ["First Artist", "Second Artist"],
  completed_at: "2026-10-08T15:04:05.000Z",
  ...over,
});

const play = (over: Partial<PlayedTrack> = {}): PlayedTrack => ({
  title: "Opening",
  artists: ["First Artist"],
  played_at: "2026-10-08T15:04:05.000Z",
  ...over,
});

const error = (over: Partial<IpcError> = {}): IpcError => ({
  code: "STORAGE",
  message: "The saved data could not be read.",
  retryable: false,
  ...over,
});

describe("formatHeardOn", () => {
  it("writes the date alone", () => {
    expect(formatHeardOn("2026-10-08T15:04:05.000Z", "UTC")).toBe("Oct 8, 2026");
  });

  it("follows the time zone it is given", () => {
    expect(formatHeardOn("2026-10-08T23:30:00.000Z", "UTC")).toBe("Oct 8, 2026");
    expect(formatHeardOn("2026-10-08T23:30:00.000Z", "Asia/Tokyo")).toBe("Oct 9, 2026");
  });

  it("does not invent a date for text it cannot read", () => {
    expect(formatHeardOn("not a date", "UTC")).toBe("At an unknown date");
  });
});

describe("formatPlayedAt", () => {
  it("writes the date and the time", () => {
    expect(formatPlayedAt("2026-10-08T15:04:05.000Z", "UTC")).toMatch(/^Oct 8, 2026, 3:04\sPM$/);
  });

  it("follows the time zone it is given", () => {
    expect(formatPlayedAt("2026-10-08T15:04:05.000Z", "Asia/Tokyo")).toMatch(
      /^Oct 9, 2026, 12:04\sAM$/,
    );
  });

  it("does not invent a time for text it cannot read", () => {
    expect(formatPlayedAt("", "UTC")).toBe("At an unknown time");
  });
});

// The screen shows a short time; the full one stays in the accessible name.
const NOW = new Date("2026-12-11T12:00:00Z");

describe("shortPlayedAt", () => {
  it("is short on screen: the month, the day and a 24-hour clock, with no year", () => {
    expect(shortPlayedAt("2026-10-08T09:57:00.000Z", "UTC", NOW)).toBe("Oct 8 9:57");
    expect(shortPlayedAt("2026-10-08T15:04:05.000Z", "UTC", NOW)).toBe("Oct 8 15:04");
    expect(shortPlayedAt("2026-10-08T00:04:00.000Z", "UTC", NOW)).toBe("Oct 8 0:04");
  });

  // A 12-hour clock without AM or PM would be ambiguous ("Oct 8 3:04"), and the
  // 24-hour one is shorter: it is pinned for every hour of the day.
  it("the short time uses the 24-hour clock", () => {
    for (let hour = 0; hour < 24; hour++) {
      const at = `2026-10-08T${String(hour).padStart(2, "0")}:07:00.000Z`;
      expect(shortPlayedAt(at, "UTC", NOW)).toBe(`Oct 8 ${hour}:07`);
    }
    expect(shortPlayedAt("2025-10-08T21:05:00.000Z", "UTC", NOW)).toBe("Oct 8, 2025 21:05");
    expect(shortPlayedAt("2026-10-08T21:05:00.000Z", "UTC", NOW)).not.toMatch(/am|pm/i);
  });

  it("shows the year only when it is not the current year", () => {
    expect(shortPlayedAt("2025-10-08T09:57:00.000Z", "UTC", NOW)).toBe("Oct 8, 2025 9:57");
    expect(shortPlayedAt("2027-01-02T09:57:00.000Z", "UTC", NOW)).toBe("Jan 2, 2027 9:57");
    expect(shortPlayedAt("2026-01-01T00:00:00.000Z", "UTC", NOW)).toBe("Jan 1 0:00");
  });

  it("follows the time zone, the year too", () => {
    expect(shortPlayedAt("2026-10-08T15:04:05.000Z", "Asia/Tokyo", NOW)).toBe("Oct 9 0:04");
    expect(shortPlayedAt("2026-12-31T23:30:00.000Z", "Asia/Tokyo", NOW)).toBe("Jan 1, 2027 8:30");
  });

  it("does not invent a time for text it cannot read", () => {
    expect(shortPlayedAt("", "UTC", NOW)).toBe("Unknown time");
  });
});

describe("shortHeardOn", () => {
  it("is the day alone, with the year only outside the current year", () => {
    expect(shortHeardOn("2026-10-08T15:04:05.000Z", "UTC", NOW)).toBe("Oct 8");
    expect(shortHeardOn("2025-10-08T15:04:05.000Z", "UTC", NOW)).toBe("Oct 8, 2025");
    expect(shortHeardOn("not a date", "UTC", NOW)).toBe("Unknown date");
  });
});

describe("stateFromAnswers", () => {
  it("keeps the full date and time beside the short one on every entry", () => {
    const state = stateFromAnswers([play()], [album()], "UTC", NOW);

    expect(state.kind === "ready" && state.plays[0]).toMatchObject({
      short: "Oct 8 15:04",
      when: expect.stringMatching(/^Oct 8, 2026, 3:04\sPM$/),
    });
    expect(state.kind === "ready" && state.albums[0]).toMatchObject({
      short: "Oct 8",
      when: "Oct 8, 2026",
    });
  });

  it("is empty when nothing was heard or played", () => {
    expect(stateFromAnswers([], [], "UTC")).toEqual({ kind: "empty" });
  });

  it("names the albums, joins their artists and dates them", () => {
    const state = stateFromAnswers([], [album()], "UTC", NOW);

    expect(state).toEqual({
      kind: "ready",
      albums: [
        {
          key: "a1|2026-10-08T15:04:05.000Z",
          title: "Alpha",
          artists: "First Artist, Second Artist",
          at: "2026-10-08T15:04:05.000Z",
          when: "Oct 8, 2026",
          short: "Oct 8",
        },
      ],
      plays: [],
      problem: null,
    });
  });

  it("uses neutral copy for an album that left the shelf", () => {
    const state = stateFromAnswers([], [album({ title: null, artists: [] })], "UTC");

    expect(state.kind === "ready" && state.albums[0]).toMatchObject({
      title: UNNAMED_ALBUM,
      artists: "",
    });
  });

  it("keeps the order of the plays and tells repeats apart", () => {
    const state = stateFromAnswers(
      [
        play({ title: "Newest", played_at: "2026-10-08T16:00:00.000Z" }),
        play({ title: "Same", played_at: "2026-10-08T15:00:00.000Z" }),
        play({ title: "Same", played_at: "2026-10-08T15:00:00.000Z" }),
      ],
      [],
      "UTC",
    );

    expect(state.kind === "ready" && state.plays.map((p) => p.title)).toEqual([
      "Newest",
      "Same",
      "Same",
    ]);
    const keys = state.kind === "ready" ? state.plays.map((p) => p.key) : [];
    expect(new Set(keys).size).toBe(3);
  });

  it("shows a play with its artists and its time", () => {
    const state = stateFromAnswers(
      [play({ artists: ["A", "B"] }), play({ artists: [] })],
      [],
      "UTC",
    );

    expect(state.kind === "ready" && state.plays[0]).toMatchObject({
      title: "Opening",
      artists: "A, B",
      at: "2026-10-08T15:04:05.000Z",
    });
    expect(state.kind === "ready" && state.plays[0]?.when).toMatch(/^Oct 8, 2026, 3:04\sPM$/);
    expect(state.kind === "ready" && state.plays[1]?.artists).toBe("");
  });

  it("uses neutral copy for a play stored without a title", () => {
    const state = stateFromAnswers([play({ title: "" })], [], "UTC");

    expect(state.kind === "ready" && state.plays[0]?.title).toBe(UNNAMED_TRACK);
  });

  it("is ready when only one of the two lists has entries", () => {
    expect(stateFromAnswers([play()], [], "UTC").kind).toBe("ready");
    expect(stateFromAnswers([], [album()], "UTC").kind).toBe("ready");
  });
});

describe("stateFromFailure", () => {
  const shown = stateFromAnswers([play()], [album()], "UTC");

  it("keeps what is shown and flags the failure", () => {
    const failed = error({ code: "NETWORK", message: "Try later.", retryable: true });

    expect(stateFromFailure(shown, failed)).toEqual({
      ...shown,
      problem: { message: "Try later.", retryable: true },
    });
  });

  it.each<[string, HistoryViewState]>([
    ["loading", { kind: "loading" }],
    ["empty", { kind: "empty" }],
    ["unavailable", { kind: "unavailable", message: "old", retryable: false }],
  ])("is unavailable when nothing was shown (%s)", (_label, before) => {
    expect(stateFromFailure(before, error({ retryable: true }))).toEqual({
      kind: "unavailable",
      message: "The saved data could not be read.",
      retryable: true,
    });
  });
});

describe("returnedToIdle", () => {
  it.each<Phase>(["cued", "playing", "needle_up", "runout"])(
    "is true when the turntable goes from %s to idle",
    (previous) => {
      expect(returnedToIdle(previous, "idle")).toBe(true);
    },
  );

  it("is true for the first state seen when it is idle", () => {
    expect(returnedToIdle(null, "idle")).toBe(true);
  });

  it("is false while the turntable stays idle", () => {
    expect(returnedToIdle("idle", "idle")).toBe(false);
  });

  it.each<Phase>(["cued", "playing", "needle_up", "runout"])(
    "is false when the turntable is %s now",
    (next) => {
      expect(returnedToIdle("idle", next)).toBe(false);
      expect(returnedToIdle("playing", next)).toBe(false);
      expect(returnedToIdle(null, next)).toBe(false);
    },
  );
});
