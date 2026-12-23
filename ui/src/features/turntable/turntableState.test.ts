import type { FaultCode } from "../../ipc/bindings/FaultCode";
import type { IpcError } from "../../ipc/bindings/IpcError";
import {
  currentSide,
  describeFault,
  estimatePosition,
  flipTarget,
  sideLabel,
  sideProgress,
  stateFromFailure,
  stateFromSnapshot,
  trackAfter,
  withSides,
  type TurntableViewState,
} from "./turntableState";
import { fourSides, sides, snapshot, twoSides } from "./testFixtures";
import layout from "../../../../design/art/layout.json";
import { textMetrics } from "../window/textMetrics";

/** The width of a display text row, in art pixels. */
const ROW = layout.text.line.w;

const ipcError = (code: IpcError["code"], retryable = false): IpcError => ({
  code,
  message: `copy for ${code}`,
  retryable,
});

describe("stateFromSnapshot", () => {
  it("shows an empty platter for an idle turntable", () => {
    const next = stateFromSnapshot(
      { kind: "loading" },
      snapshot({ phase: "idle", album_id: null }),
      5,
    );

    expect(next).toEqual({ kind: "idle", notice: null });
  });

  it("puts a record on the platter and remembers when the snapshot arrived", () => {
    const shot = snapshot({
      phase: "cued",
      track: null,
      track_ms: null,
      side_ms: null,
    });

    const next = stateFromSnapshot({ kind: "idle", notice: null }, shot, 42);

    expect(next).toEqual({
      kind: "record",
      snapshot: shot,
      at: 42,
      sides: null,
      notice: null,
    });
  });

  it("keeps the sides of the same record across snapshots", () => {
    const record: TurntableViewState = {
      kind: "record",
      snapshot: snapshot(),
      at: 1,
      sides,
      notice: null,
    };

    const next = stateFromSnapshot(record, snapshot({ track: 1 }), 2);

    expect(next).toMatchObject({ kind: "record", at: 2, sides });
  });

  it("drops the sides of a record that is no longer on the platter", () => {
    const record: TurntableViewState = {
      kind: "record",
      snapshot: snapshot(),
      at: 1,
      sides,
      notice: null,
    };

    const next = stateFromSnapshot(record, snapshot({ album_id: "other" }), 2);

    expect(next).toMatchObject({ kind: "record", sides: null });
  });

  it("keeps a notice while the phase stays the same and clears it when the phase changes", () => {
    const notice = { message: "Not now.", retryable: false };
    const record: TurntableViewState = {
      kind: "record",
      snapshot: snapshot({ phase: "needle_up" }),
      at: 1,
      sides: null,
      notice,
    };

    const same = stateFromSnapshot(record, snapshot({ phase: "needle_up" }), 2);
    const moved = stateFromSnapshot(record, snapshot({ phase: "playing" }), 3);

    expect(same).toMatchObject({ notice });
    expect(moved).toMatchObject({ notice: null });
  });

  it("keeps the fault of an empty platter, and drops it with the next snapshot without one", () => {
    const idle = { phase: "idle", album_id: null } as const;

    const owed = stateFromSnapshot(
      { kind: "idle", notice: null },
      snapshot({ ...idle, fault: "pause_will_retry" }),
      1,
    );

    expect(owed).toEqual({ kind: "idle", notice: null, fault: "pause_will_retry" });
    expect(stateFromSnapshot(owed, snapshot(idle), 2)).toStrictEqual({ kind: "idle", notice: null });
  });

  it("keeps a notice on an idle platter until something changes", () => {
    const notice = {
      message: "That record has nothing to play.",
      retryable: false,
    };

    const next = stateFromSnapshot(
      { kind: "idle", notice },
      snapshot({ phase: "idle", album_id: null }),
      2,
    );

    expect(next).toEqual({ kind: "idle", notice });
  });
});

describe("stateFromFailure", () => {
  it("reports a stopped turntable as stopped, whatever was shown", () => {
    const next = stateFromFailure({ kind: "idle", notice: null }, ipcError("TURNTABLE_STOPPED"));

    expect(next).toEqual({
      kind: "stopped",
      message: "copy for TURNTABLE_STOPPED",
    });
  });

  it.each([
    ["NOT_ALLOWED", false],
    ["NOTHING_TO_PLAY", false],
    ["UNKNOWN_TARGET", false],
    ["NETWORK", true],
  ] as const)("keeps an idle platter and notes the %s failure", (code, retryable) => {
    const next = stateFromFailure({ kind: "idle", notice: null }, ipcError(code, retryable));

    expect(next).toEqual({
      kind: "idle",
      notice: { message: `copy for ${code}`, retryable },
    });
  });

  it("keeps the record on the platter and notes the failure", () => {
    const record: TurntableViewState = {
      kind: "record",
      snapshot: snapshot({ phase: "needle_up" }),
      at: 1,
      sides: null,
      notice: null,
    };

    const next = stateFromFailure(record, ipcError("NOT_ALLOWED"));

    expect(next).toEqual({
      ...record,
      notice: { message: "copy for NOT_ALLOWED", retryable: false },
    });
  });

  it("asks the listener to connect again when the session is gone", () => {
    const next = stateFromFailure({ kind: "idle", notice: null }, ipcError("LOGGED_OUT"));

    expect(next).toEqual({
      kind: "idle",
      notice: {
        message: "Your Spotify session ended. Connect to Spotify again to keep listening.",
        retryable: false,
      },
    });
  });

  it("becomes an error with a retry when the first read fails", () => {
    const next = stateFromFailure({ kind: "loading" }, ipcError("NETWORK", true));

    expect(next).toEqual({
      kind: "error",
      message: "copy for NETWORK",
      retryable: true,
    });
  });
});

describe("withSides", () => {
  const record: TurntableViewState = {
    kind: "record",
    snapshot: snapshot(),
    at: 1,
    sides: null,
    notice: null,
  };

  it("attaches the sides of the record on the platter", () => {
    expect(withSides(record, "a1", sides)).toMatchObject({ sides });
  });

  it("ignores sides for a record that is not on the platter", () => {
    expect(withSides(record, "other", { ...sides, album_id: "other" })).toEqual(record);
  });

  it("ignores sides when nothing is on the platter", () => {
    const idle: TurntableViewState = { kind: "idle", notice: null };

    expect(withSides(idle, "a1", sides)).toEqual(idle);
  });
});

describe("describeFault", () => {
  const FAULTS: FaultCode[] = [
    "no_device",
    "premium_required",
    "logged_out",
    "rate_limited",
    "quota_exceeded",
    "unreachable",
    "unexpected",
    "pause_will_retry",
    "pause_given_up",
  ];

  it.each([
    ["pause_will_retry", "Elepé will try again.", `Spotify did not stop the side, so the music may still be playing. You can pause it in Spotify. Elepé will try again.`],
    ["pause_given_up", "Pause it in Spotify.", "Spotify did not stop the side, so the music may still be playing. You can pause it in Spotify."],
  ] as const)("says that Spotify did not pause, politely: %s", (fault, todo, explanation) => {
    expect(describeFault(fault)).toEqual({
      message: "Spotify did not pause.",
      todo,
      explanation,
      urgent: false,
    });
  });

  it("says what to do when Spotify is not open", () => {
    const copy = describeFault("no_device");

    expect(copy.message).toMatch(/spotify is not open/i);
    expect(copy.todo).toMatch(/open it/i);
    expect(copy.urgent).toBe(true);
  });

  it("explains that Premium is required", () => {
    expect(describeFault("premium_required").message).toMatch(/premium/i);
  });

  // The gate's key reads "Connect to Spotify", so the todo uses the same word.
  it("the logged-out todo reads Connect again", () => {
    expect(describeFault("logged_out").todo).toBe("Connect again.");
    expect(describeFault("logged_out").todo).not.toMatch(/log in/i);
  });

  it("keeps rate limiting calm", () => {
    const copy = describeFault("rate_limited");

    expect(copy.urgent).toBe(false);
    expect(copy.todo).toMatch(/wait/i);
  });

  it.each(FAULTS)(
    "has a message and something to do for %s, without the word playlist",
    (fault) => {
      const copy = describeFault(fault);

      expect(copy.message.length).toBeGreaterThan(10);
      expect(copy.todo.length).toBeGreaterThan(10);
      expect(`${copy.message} ${copy.todo}`).not.toMatch(/playlist|queue/i);
    },
  );

  // Spotify says how long the wait is, so no sentence of ours guesses it.
  it("names no minutes or hours when the quota is used up", () => {
    const { message, todo, explanation } = describeFault("quota_exceeded");

    expect(`${message} ${todo} ${explanation}`).not.toMatch(/\b(minute|hour|day)s?\b/i);
    expect(todo).toBe("Try again later.");
    expect(explanation).toMatch(/side keeps playing/i);
    expect(explanation).toMatch(/runout is still watched/i);
    expect(explanation).toMatch(/position may be less exact/i);
  });

  // The display keeps the short copy; a listener who cannot see it is told the
  // full explanation the fault had before it was shortened.
  const FULL: [FaultCode, string][] = [
    [
      "no_device",
      "Spotify is not open on this computer, so there is nothing to play on. Open the Spotify app, then drop the needle again.",
    ],
    [
      "premium_required",
      "Spotify Premium is required to play records from Elepé. Spotify only lets Premium accounts be controlled this way. Upgrade your account, then drop the needle again.",
    ],
    ["logged_out", "Your Spotify session ended. Connect to Spotify again, then drop the needle."],
    [
      "rate_limited",
      "Spotify asked Elepé to slow down. Wait a moment before the next action. The record is not affected.",
    ],
    [
      "quota_exceeded",
      "Elepé has used up its Spotify request quota for now. The side keeps playing and the runout is still watched, but the position may be less exact.",
    ],
    [
      "unreachable",
      "Spotify could not be reached. Check your internet connection, then drop the needle again.",
    ],
    [
      "unexpected",
      "Something went wrong with the player. Drop the needle again. If it keeps happening, put the record back in its sleeve and restart Elepé.",
    ],
  ];

  it.each(FULL)("%s carries its full original explanation beside the short copy", (fault, full) => {
    const copy = describeFault(fault);

    expect(copy.explanation).toBe(full);
    expect(copy.explanation.length).toBeGreaterThan(`${copy.message} ${copy.todo}`.length);
    expect(copy.explanation).not.toMatch(/playlist|queue/i);
  });

  // Row 1 holds what happened and row 2 what to do, each in one row of the
  // display, so neither moves: both fit the 172 art px of a text row at every
  // scale and in both faces (the worst case is 2x and 4x, where a line is 14 or 15).
  it.each(FAULTS)("the message and the todo of %s fit one display row, in both faces", (fault) => {
    const copy = describeFault(fault);

    for (const scale of [2, 3, 4]) {
      for (const face of ["pixel", "accessible"] as const) {
        const metrics = textMetrics(scale, face);
        expect(metrics.width(copy.message), `${fault} message at ${scale}x ${face}`).toBeLessThanOrEqual(
          ROW,
        );
        expect(metrics.width(copy.todo), `${fault} todo at ${scale}x ${face}`).toBeLessThanOrEqual(ROW);
      }
    }
  });
});

describe("sides and tracks", () => {
  it("finds the side facing up", () => {
    expect(currentSide(sides, snapshot({ side: 0 }))?.label).toBe("A");
    expect(currentSide(sides, snapshot({ side: 1 }))?.label).toBe("B");
  });

  it("finds no side without sides, without an index or past the end", () => {
    expect(currentSide(null, snapshot())).toBeNull();
    expect(currentSide(sides, snapshot({ side: null }))).toBeNull();
    expect(currentSide(sides, snapshot({ side: 7 }))).toBeNull();
  });

  it("names the track that follows the one under the needle", () => {
    const side = sides.sides[0]!;

    expect(trackAfter(side, 0)?.title).toBe("Middle");
    expect(trackAfter(side, 1)?.title).toBe("Closing");
  });

  it("has no next track after the last one, without a track or without a side", () => {
    const side = sides.sides[0]!;

    expect(trackAfter(side, 2)).toBeNull();
    expect(trackAfter(side, null)).toBeNull();
    expect(trackAfter(null, 0)).toBeNull();
  });
});

describe("estimatePosition", () => {
  it("lets a playing needle advance between snapshots", () => {
    const shot = snapshot({
      phase: "playing",
      side_ms: 10_000,
      track_ms: 4_000,
    });

    expect(estimatePosition(shot, 1_000, 3_500, 600_000)).toEqual({
      sideMs: 12_500,
      trackMs: 6_500,
    });
  });

  it("holds a lifted needle where it is", () => {
    const shot = snapshot({
      phase: "needle_up",
      side_ms: 10_000,
      track_ms: 4_000,
    });

    expect(estimatePosition(shot, 1_000, 9_000, 600_000)).toEqual({
      sideMs: 10_000,
      trackMs: 4_000,
    });
  });

  it("never runs past the end of the side", () => {
    const shot = snapshot({
      phase: "playing",
      side_ms: 599_000,
      track_ms: 299_000,
    });

    expect(estimatePosition(shot, 0, 5_000, 600_000)?.sideMs).toBe(600_000);
  });

  it("does not run backwards when the clock does", () => {
    const shot = snapshot({
      phase: "playing",
      side_ms: 10_000,
      track_ms: 4_000,
    });

    expect(estimatePosition(shot, 5_000, 4_000, null)).toEqual({
      sideMs: 10_000,
      trackMs: 4_000,
    });
  });

  it("has no position before the needle is down", () => {
    const shot = snapshot({ phase: "cued", side_ms: null, track_ms: null });

    expect(estimatePosition(shot, 0, 1_000, 600_000)).toBeNull();
  });
});

describe("sideProgress", () => {
  it("is the fraction of the side already played", () => {
    expect(sideProgress(150_000, 600_000)).toBe(0.25);
  });

  it("stays between nothing and the whole side", () => {
    expect(sideProgress(-5, 600_000)).toBe(0);
    expect(sideProgress(700_000, 600_000)).toBe(1);
  });

  it("is nothing for a side without length", () => {
    expect(sideProgress(1_000, 0)).toBe(0);
  });
});

describe("sideLabel", () => {
  it("names the side facing up from the sides", () => {
    expect(sideLabel(sides, snapshot({ side: 1 }))).toBe("B");
  });

  it("falls back to the letter of the side index when the sides are unknown", () => {
    expect(sideLabel(null, snapshot({ side: 0 }))).toBe("A");
    expect(sideLabel(null, snapshot({ side: 2 }))).toBe("C");
  });

  it("has no label before a side is chosen", () => {
    expect(sideLabel(sides, snapshot({ side: null }))).toBeNull();
  });
});

describe("flipTarget", () => {
  const onSide = (side: number | null) => snapshot({ phase: "runout", side });

  it("turns the record over to the other side of the same disc", () => {
    expect(flipTarget(twoSides, onSide(0))).toEqual({ label: "B", sameDisc: true });
    expect(flipTarget(fourSides, onSide(2))).toEqual({ label: "D", sameDisc: true });
  });

  it("puts on the first side of the next disc after the second side of a disc", () => {
    expect(flipTarget(fourSides, onSide(1))).toEqual({ label: "C", sameDisc: false });
  });

  it("offers nothing after the last side, or when the next side is blank", () => {
    expect(flipTarget(fourSides, onSide(3))).toBeNull();
    expect(flipTarget(sides, onSide(0))).toBeNull();
  });

  it("works from the side index when the sides are not known", () => {
    expect(flipTarget(null, onSide(0))).toEqual({ label: "B", sameDisc: true });
    expect(flipTarget(null, onSide(1))).toEqual({ label: "C", sameDisc: false });
    expect(flipTarget(null, onSide(null))).toBeNull();
  });
});
