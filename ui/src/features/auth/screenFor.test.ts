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
  ...ERROR_CODES.map((code): AuthViewState => ({ kind: "error", code, message: "x", retryable: false, logout: true })),
];

const PAGES = [null, "start", "step-1", "step-2", "step-3", "step-4", "box", "help-1", "help-2"] as const;
const SETUPS: SetupState[] = [
  ...PAGES.flatMap((page) =>
    [null, ...ERROR_CODES].map((failure): SetupState => ({ ...emptySetup, page, failure })),
  ),
  ...PAGES.flatMap((page) =>
    ([null, "yes", "no"] as const).flatMap((copied) =>
      [false, true].map((noBrowser): SetupState => ({ ...emptySetup, page, copied, noBrowser })),
    ),
  ),
];

const keys = (screen: Screen): ScreenKey[] => {
  const { keys = [], foot } = pageFor(screen);
  return [...keys, foot?.left, ...(foot?.right ?? [])].filter((one) => one !== undefined);
};
/** The keys that act, against those that move between pages or leave. */
const MOVES = ["back", "next", "haveId", "cancel", "help"];
const noBrowser = (screen: Screen) => screen.kind === "step" && screen.noBrowser;
const acting = (screen: Screen) => keys(screen).filter(({ does }) => !MOVES.includes(does));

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
      change: false,
    });
    expect(screenFor({ kind: "ended" }, setup({ page: "box", from: "settings" }))).toEqual({
      kind: "box",
      failure: null,
      change: true,
    });
    expect(screenFor({ kind: "unknown_client_id" }, setup({ page: "start" }))).toEqual({ kind: "start" });
    expect(screenFor({ kind: "missing_client_id" }, setup({ page: "step-3" }))).toEqual({ kind: "step", step: 3 });
    expect(screenFor({ kind: "logged_out" }, setup({ failure: "LOGIN_TIMEOUT" }))).toEqual({
      kind: "failure",
      code: "LOGIN_TIMEOUT",
      again: "connect",
    });
  });

  it.each([
    [{ kind: "loading" }, { kind: "loading" }],
    [{ kind: "missing_client_id" }, { kind: "start" }],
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
    // The first read of the session has nothing to press: the one state spotify-setup "No dead end" excepts.
    .filter(({ kind }) => kind !== "loading");

  const firstHelp = (screen: Screen) => screen.kind === "help" && screen.page === 1;

  it("has a key, and at most one that acts", () => {
    expect(screens.length).toBeGreaterThan(100);
    for (const screen of screens) {
      expect(keys(screen).length, JSON.stringify(screen)).toBeGreaterThan(0);
      const most = firstHelp(screen) ? 3 : noBrowser(screen) ? 2 : 1;
      expect(acting(screen).length, JSON.stringify(screen)).toBeLessThanOrEqual(most);
    }
  });

  it("only the browser failure of step 1 and the first help page have more than one key that acts", () => {
    const two = screens.filter((screen) => acting(screen).length > 1);
    expect(two.length).toBeGreaterThan(0);
    for (const screen of two) {
      const labels = acting(screen).map(({ label }) => label);
      if (screen.kind === "step") {
        expect(screen).toMatchObject({ step: 1, noBrowser: true });
        expect(labels).toEqual(["Copy", "Try again"]);
      } else {
        expect(screen).toMatchObject({ kind: "help", page: 1 });
        expect(labels).toEqual(
          screen.kind === "help" && screen.noBrowser ? ["Copy", "Try again"] : ["Copy", "Open the page", "Try again"],
        );
      }
    }
    expect(two.some(firstHelp)).toBe(true);
  });

  it("opens each help page over what the session says, and under a connection", () => {
    expect(screenFor({ kind: "logged_out" }, setup({ page: "help-1" }))).toEqual({ kind: "help", page: 1 });
    expect(screenFor({ kind: "ended" }, setup({ page: "help-2" }))).toEqual({ kind: "help", page: 2 });
    expect(screenFor({ kind: "connecting", step: "waiting" }, setup({ page: "help-1" }))).toEqual({ kind: "waiting" });
  });

  it("the help pages connect with Try again, and only the second one is left by Back alone", () => {
    expect(pageFor({ kind: "help", page: 1 })).toMatchObject({
      step: 1,
      of: 2,
      foot: {
        left: { label: "Back", does: "back" },
        right: [
          { label: "Try again", does: "connect" },
          { label: "Next", does: "next" },
        ],
      },
    });
    expect(pageFor({ kind: "help", page: 2 })).toMatchObject({
      step: 2,
      of: 2,
      foot: { left: { label: "Back", does: "back" }, right: [{ label: "Try again", does: "connect" }] },
    });
  });

  it("has Copy only where it shows the text that is copied, never beside the box", () => {
    for (const screen of screens) {
      const page = pageFor(screen);
      expect(keys(screen).some(({ does }) => does === "copy"), JSON.stringify(screen)).toBe(page.copy !== undefined);
      if (page.box) expect(page.copy).toBeUndefined();
    }
  });

  it("has its drawing on every step and on the box, with each failure, and on no other page", () => {
    for (const screen of screens) {
      const { lit } = pageFor(screen);
      const expected =
        screen.kind === "box"
          ? "id"
          : screen.kind === "step" && !screen.noBrowser
            ? ["create", "name", "address", "save"][screen.step - 1]
            : undefined;
      expect(lit, JSON.stringify(screen)).toBe(expected);
    }
  });

  it("has Cancel while it waits, and the key for an error once the browser is open", () => {
    expect(keys({ kind: "checking" }).map(({ does }) => does)).toEqual(["cancel"]);
    expect(keys({ kind: "waiting" }).map(({ does }) => does)).toEqual(["help", "cancel"]);
  });

  it("the start page has two keys that move, and each step moves back and on", () => {
    expect(pageFor({ kind: "start" }).keys).toEqual([
      { label: "Start", does: "next" },
      { label: "I have a Client ID", does: "haveId" },
    ]);
    for (const step of [1, 2, 3, 4] as const) {
      expect(pageFor({ kind: "step", step })).toMatchObject({
        step,
        foot: { left: { label: "Back", does: "back" }, right: [{ label: "Next", does: "next" }] },
      });
    }
  });

  it("numbers the box as step 5, except when it was opened from Settings", () => {
    expect(pageFor({ kind: "box", failure: null, change: false })).toMatchObject({ step: 5 });
    const change = pageFor({ kind: "box", failure: "CLIENT_ID_SHAPE", change: true });
    expect(change.step).toBeUndefined();
    expect(change.heading).toBe("Change your Client ID");
    expect(change.body).toBe("That is not a Client ID. Copy it again from Spotify.");
  });

  it("the box leaves with Back and goes on with Connect", () => {
    expect(pageFor({ kind: "box", failure: null, change: false }).foot).toEqual({
      left: { label: "Back", does: "back" },
      right: [{ label: "Connect", does: "connect" }],
    });
  });

  it("a failure takes the place of the box's text, on the band, and is announced", () => {
    expect(pageFor({ kind: "box", failure: null, change: false })).toMatchObject({ band: false, announce: null });
    expect(pageFor({ kind: "box", failure: "NETWORK", change: false })).toMatchObject({
      heading: "Paste your Client ID",
      body: "No connection to Spotify. Check your internet and try again.",
      band: true,
      announce: "alert",
    });
  });

  it("does again what failed: connects, or asks where the session stands", () => {
    expect(pageFor({ kind: "failure", code: "NETWORK", again: "connect" }).keys![0]!.does).toBe("connect");
    expect(pageFor({ kind: "failure", code: "NETWORK", again: "status" }).keys![0]!.does).toBe("status");
  });

  it.each(["CREDENTIAL_STORE", "UNEXPECTED", "INVALID_CONFIG", "NETWORK"] as const)(
    "says that a log out that failed with %s left the listener logged in, and logs out again",
    (code) => {
      const session: AuthViewState = { kind: "error", code, message: "x", retryable: false, logout: true };

      const screen = screenFor(session, emptySetup)!;

      expect(screen).toEqual({ kind: "failure", code, again: "logout" });
      expect(pageFor(screen)).toEqual({
        heading: "Still logged in",
        body: "Elepé could not log you out. Try again.",
        announce: "alert",
        keys: [{ label: "Try again", does: "logout" }],
      });
    },
  );

  it("does not say that Spotify no longer knows an ID that was only tried and never worked", () => {
    expect(screenFor({ kind: "unknown_client_id" }, setup({ neverWorked: true }))).toEqual({ kind: "connect" });
  });

  it("Set up again opens the start page, on the failure's page and on the session's", () => {
    expect(pageFor({ kind: "unknown_client_id" }).keys).toEqual([{ label: "Set up again", does: "setUpAgain" }]);
    expect(pageFor({ kind: "failure", code: "CLIENT_ID_UNKNOWN", again: "connect" }).keys![0]!.does).toBe("setUpAgain");
  });
});
