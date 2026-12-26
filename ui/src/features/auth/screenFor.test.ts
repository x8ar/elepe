import { ERROR_CODES } from "../../ipc/errors";
import type { AuthViewState } from "./authState";
import { pageFor, screenFor, type Screen, type ScreenKey } from "./screenFor";
import { emptySetup, type SetupState } from "./setupStore";

const SESSIONS: AuthViewState[] = [
  { kind: "loading" },
  { kind: "logged_out" },
  { kind: "ended" },
  { kind: "unknown_client_id" },
  { kind: "missing_client_id" },
  { kind: "connecting" },
  { kind: "connecting", step: "checking" },
  { kind: "connecting", step: "trying" },
  { kind: "connecting", step: "waiting" },
  { kind: "connecting", step: "finishing" },
  { kind: "connected", account: null },
  ...ERROR_CODES.map((code): AuthViewState => ({ kind: "error", code, message: "x", retryable: false })),
];

const SETUPS: SetupState[] = [null, "box" as const].flatMap((page) =>
  [null, ...ERROR_CODES].map((failure): SetupState => ({ ...emptySetup, page, failure })),
);

const keys = (screen: Screen): ScreenKey[] => {
  const { key, foot } = pageFor(screen);
  return [key, foot?.left, foot?.right].filter((one) => one !== undefined);
};
/** The keys that act, against those that move between pages or leave. */
const acting = (screen: Screen) => keys(screen).filter(({ does }) => does !== "back" && does !== "cancel");

const setup = (over: Partial<SetupState>): SetupState => ({ ...emptySetup, ...over });

describe("screenFor: the first match wins", () => {
  it("shows nothing once connected, whatever the setup holds", () => {
    expect(screenFor({ kind: "connected", account: null }, setup({ page: "box", failure: "NETWORK" }))).toBeNull();
  });

  it.each([
    [undefined, "checking"],
    ["checking", "checking"],
    ["trying", "checking"],
    ["waiting", "waiting"],
    ["finishing", "checking"],
  ] as const)("shows a connection under way (%s) over an open page", (step, kind) => {
    expect(screenFor({ kind: "connecting", step }, setup({ page: "box", failure: "NETWORK" }))).toEqual({ kind });
  });

  it("shows an open page over what the session says", () => {
    expect(screenFor({ kind: "ended" }, setup({ page: "box", failure: "CLIENT_ID_SHAPE" }))).toEqual({
      kind: "box",
      failure: "CLIENT_ID_SHAPE",
    });
    expect(screenFor({ kind: "ended" }, setup({ page: "box" }))).toEqual({ kind: "box", failure: null });
    expect(screenFor({ kind: "logged_out" }, setup({ failure: "LOGIN_TIMEOUT" }))).toEqual({
      kind: "failure",
      code: "LOGIN_TIMEOUT",
      again: "connect",
    });
  });

  it.each([
    [{ kind: "loading" }, { kind: "loading" }],
    [{ kind: "missing_client_id" }, { kind: "missing_client_id" }],
    [{ kind: "ended" }, { kind: "ended" }],
    [{ kind: "unknown_client_id" }, { kind: "unknown_client_id" }],
    [{ kind: "logged_out" }, { kind: "connect" }],
    [
      { kind: "error", code: "NETWORK", message: "x", retryable: true },
      { kind: "failure", code: "NETWORK", again: "status" },
    ],
  ] as const)("or else what the session says: %o", (session, screen) => {
    expect(screenFor(session, emptySetup)).toEqual(screen);
  });
});

describe("every screen", () => {
  const screens = SESSIONS.flatMap((session) => SETUPS.map((state) => screenFor(session, state)))
    .filter((screen) => screen !== null)
    // The first read of the session has nothing to press.
    .filter(({ kind }) => kind !== "loading");

  it("has a key, and at most one that acts", () => {
    expect(screens.length).toBeGreaterThan(100);
    for (const screen of screens) {
      expect(keys(screen).length, JSON.stringify(screen)).toBeGreaterThan(0);
      expect(acting(screen).length, JSON.stringify(screen)).toBeLessThanOrEqual(1);
    }
  });

  it("has Cancel while it waits", () => {
    for (const kind of ["checking", "waiting"] as const) {
      expect(keys({ kind }).map(({ does }) => does)).toEqual(["cancel"]);
    }
  });

  it("the box leaves with Back and goes on with Connect", () => {
    expect(pageFor({ kind: "box", failure: null }).foot).toEqual({
      left: { label: "Back", does: "back" },
      right: { label: "Connect", does: "connect" },
    });
  });

  it("a failure takes the place of the box's text, on the band, and is announced", () => {
    expect(pageFor({ kind: "box", failure: null })).toMatchObject({ band: false, announce: null });
    expect(pageFor({ kind: "box", failure: "NETWORK" })).toMatchObject({
      heading: "Paste your Client ID",
      body: "No connection to Spotify. Check your internet and try again.",
      band: true,
      announce: "alert",
    });
  });

  it("does again what failed: connects, or asks where the session stands", () => {
    expect(pageFor({ kind: "failure", code: "NETWORK", again: "connect" }).key?.does).toBe("connect");
    expect(pageFor({ kind: "failure", code: "NETWORK", again: "status" }).key?.does).toBe("status");
  });

  it("the screen of a missing ID opens the box for a listener who has one", () => {
    expect(pageFor({ kind: "missing_client_id" }).key).toEqual({ label: "I have a Client ID", does: "openBox" });
  });

  it("does not say that Spotify no longer knows an ID that was only tried and never worked", () => {
    expect(screenFor({ kind: "unknown_client_id" }, setup({ neverWorked: true }))).toEqual({ kind: "connect" });
  });

  it("Set up again opens the box, on the failure's page and on the session's", () => {
    expect(pageFor({ kind: "unknown_client_id" }).key).toEqual({ label: "Set up again", does: "openBox" });
    expect(pageFor({ kind: "failure", code: "CLIENT_ID_UNKNOWN", again: "connect" }).key?.does).toBe("openBox");
  });
});
