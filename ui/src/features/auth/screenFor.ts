/**
 * What the session screen shows, and the words and keys of each page. Pure, so that one test can go through every
 * combination of the session and the set up and ask for a key that works.
 */
import type { ErrorCode } from "../../ipc/bindings/ErrorCode";
import type { AuthViewState } from "./authState";
import type { SetupState } from "./setupStore";
import {
  BOX_PAGE,
  BOX_TEXTS,
  CHANGE_BOX_PAGE,
  CONNECTION_PAGES,
  DASHBOARD_ADDRESS,
  failurePage,
  HELP_PAGES,
  isBoxFailure,
  KEYS,
  LOGOUT_FAILED,
  NO_BROWSER_PAGE,
  NOT_COPIED,
  REDIRECT_ADDRESS,
  START_PAGE,
  STEP_PAGES,
  TERMS_NO_BROWSER,
  TERMS_PAGE,
  type Lit,
  type SetupText,
} from "./setupTexts";

/** The steps of the guide, the box included. */
export const STEP_COUNT = 5;

/**
 * What a page with Spotify's address or a text to copy can be in: a browser that did not open, `again` counting the
 * times after the first, and how the latest Copy went.
 */
interface Tried {
  noBrowser?: boolean;
  again?: number;
  copied?: "yes" | "no";
}

export type Screen =
  | { kind: "loading" }
  | { kind: "checking" }
  | { kind: "waiting" }
  /** What the listener agrees to before the guide. `again` counts the times the browser did not open after the first. */
  | { kind: "terms"; noBrowser?: boolean; again?: number }
  /** The guide: its start page and steps 1 to 4. */
  | { kind: "start" }
  /** Only step 1 has the key that opens Spotify's page, so only it can be in `noBrowser`. */
  | ({ kind: "step"; step: 1 | 2 | 3 | 4 } & Tried)
  /** The help for an error that Spotify shows. */
  | ({ kind: "help"; page: 1 | 2 } & Tried)
  /** The box for the Client ID, step 5 or a change, with what went wrong from it, if anything. */
  | { kind: "box"; failure: ErrorCode | null; change: boolean }
  /** A failure on a page of its own. `again` is what its key does, which is what failed. */
  | { kind: "failure"; code: ErrorCode; again: "connect" | "status" | "logout" }
  | { kind: "connect" }
  | { kind: "ended" }
  | { kind: "unknown_client_id" };

/** What of the set up a page shows; `opens` is whether it has the key that opens Spotify's page. */
const tried = ({ noBrowser, refusals, copied }: SetupState, opens: boolean): Tried => ({
  ...(noBrowser && opens && { noBrowser }),
  ...(noBrowser && opens && refusals > 1 && { again: refusals - 1 }),
  ...(copied && { copied }),
});

const step = (step: 1 | 2 | 3 | 4, setup: SetupState): Screen => ({ kind: "step", step, ...tried(setup, step === 1) });

/**
 * The first that applies: connected, which shows nothing; a connection under way; an open page or a failed
 * connection; and then what the session says.
 */
export function screenFor(session: AuthViewState, setup: SetupState): Screen | null {
  if (session.kind === "connected") return null;
  if (session.kind === "connecting") return { kind: session.step === "waiting" ? "waiting" : "checking" };
  switch (setup.page) {
    case "box":
      return { kind: "box", failure: setup.failure, change: setup.from === "settings" };
    case "start":
      return { kind: "start" };
    case "step-1":
      return step(1, setup);
    case "step-2":
      return step(2, setup);
    case "step-3":
      return step(3, setup);
    case "step-4":
      return step(4, setup);
    case "help-1":
      return { kind: "help", page: 1, ...tried(setup, true) };
    case "help-2":
      return { kind: "help", page: 2 };
  }
  if (setup.failure) return { kind: "failure", code: setup.failure, again: "connect" };
  switch (session.kind) {
    case "logged_out":
      return { kind: "connect" };
    case "error":
      return { kind: "failure", code: session.code, again: session.logout ? "logout" : "status" };
    case "unknown_client_id":
      return { kind: setup.neverWorked ? "connect" : "unknown_client_id" };
    case "missing_client_id":
      return setup.agreed ? { kind: "start" } : { kind: "terms", ...tried(setup, true) };
    default:
      return { kind: session.kind };
  }
}

/**
 * A key of a page: its words, and what pressing it does. `back`, `next`, `haveId`, `cancel`, `help` and `agree`
 * move or leave.
 */
export interface ScreenKey {
  label: string;
  does:
    | "connect"
    | "status"
    | "logout"
    | "setUpAgain"
    | "open"
    | "terms"
    | "privacy"
    | "copy"
    | "back"
    | "next"
    | "haveId"
    | "cancel"
    | "help"
    | "agree";
  /** It looks unlike the keys around it: they only open something, and this one decides. */
  main?: boolean;
}

export interface ScreenPage {
  heading: string;
  /** The logo stands in the heading in the place of the name, which ends it. */
  logo?: boolean;
  /** Its number among the steps, at the right of the heading. */
  step?: number;
  /** How many steps there are, when they are not the five of the guide. */
  of?: number;
  /** Tells apart two failures with the same words, so that each one is announced. */
  again?: number;
  /** Block text: it wraps, and its lines are counted by `wrapLines`, so it is a plain string. */
  body: string;
  /** `alert` interrupts assistive technology; `status` is announced politely. */
  announce: "status" | "alert" | null;
  /** The text took the place of another on a page that stays: it goes on the dark band. */
  band?: boolean;
  /** A second paragraph. */
  note?: string;
  /** The text to copy, on a slip, a row each. */
  copy?: readonly string[];
  /** The page says that it was copied. */
  copied?: boolean;
  /** The box for the Client ID, under the text. */
  box?: boolean;
  /** Under the content. */
  keys?: ScreenKey[];
  /** A row of its own right under those keys, for what goes on. */
  second?: ScreenKey[];
  /** The drawing over the bottom row, and what it lights. */
  lit?: Lit;
  /** The bottom row: what leaves at the left, what goes on at the right. */
  foot?: { left?: ScreenKey; right?: ScreenKey[] };
}

const page = (
  { heading, body, key }: SetupText,
  does: ScreenKey["does"],
  announce: ScreenPage["announce"] = null,
): ScreenPage => ({ heading, body, announce, keys: [{ label: key, does }] });

const BACK: ScreenKey = { label: KEYS.back, does: "back" };
const COPY: ScreenKey = { label: KEYS.copy, does: "copy" };
const OPEN: ScreenKey = { label: KEYS.open, does: "open" };
const OPEN_AGAIN: ScreenKey = { label: KEYS.tryAgain, does: "open" };
const NEXT: ScreenKey = { label: KEYS.next, does: "next" };
const CONNECT_AGAIN: ScreenKey = { label: KEYS.tryAgain, does: "connect" };

/** What the drawing of each of steps 1 to 4 lights. */
const LIT = ["create", "name", "address", "save"] as const;

/**
 * What a page with a text to copy or Spotify's page to open says and shows. A browser that did not open and a text
 * that was not copied take the place of its text.
 */
function outsideParts({ noBrowser, again, copied }: Tried, body: string, address?: readonly string[]) {
  const refused = copied === "no";
  const failed = noBrowser || refused;
  return {
    body: refused ? NOT_COPIED : noBrowser ? NO_BROWSER_PAGE.body : body,
    band: failed,
    announce: failed ? ("alert" as const) : null,
    again,
    copy: noBrowser ? DASHBOARD_ADDRESS : address,
    copied: copied === "yes",
  };
}

/** Steps 1 to 4. */
function stepPage(screen: Extract<Screen, { kind: "step" }>): ScreenPage {
  const { step, noBrowser } = screen;
  const text = STEP_PAGES[step - 1]!;
  const parts = outsideParts(screen, text.body, step === 3 ? REDIRECT_ADDRESS : undefined);
  return {
    heading: text.heading,
    step,
    ...parts,
    note: noBrowser ? undefined : text.note,
    keys: noBrowser ? [COPY, OPEN_AGAIN] : step === 1 ? [OPEN] : parts.copy ? [COPY] : undefined,
    lit: noBrowser ? undefined : LIT[step - 1],
    foot: { left: BACK, right: [NEXT] },
  };
}

/**
 * The two pages of help. When the browser does not open from the first, its "Try again" asks for Spotify's page again,
 * so the one that connects gives way: two keys never share a name.
 */
function helpPage(screen: Extract<Screen, { kind: "help" }>): ScreenPage {
  const { page, noBrowser } = screen;
  const { heading, body } = HELP_PAGES[page - 1]!;
  const numbered = { heading, step: page, of: HELP_PAGES.length };
  if (page === 2) return { ...numbered, body, announce: null, foot: { left: BACK, right: [CONNECT_AGAIN] } };
  return {
    ...numbered,
    ...outsideParts(screen, body, REDIRECT_ADDRESS),
    keys: noBrowser ? [COPY, OPEN_AGAIN] : [COPY, OPEN],
    foot: { left: BACK, right: noBrowser ? [NEXT] : [CONNECT_AGAIN, NEXT] },
  };
}

const waits = ({ heading, body, key }: SetupText): ScreenPage => ({
  heading,
  body,
  announce: "status",
  foot: { left: { label: key, does: "cancel" } },
});

export function pageFor(screen: Screen): ScreenPage {
  switch (screen.kind) {
    case "loading":
      return { heading: "Spotify", body: "Checking your Spotify session…", announce: "status" };
    case "checking":
      return waits(CONNECTION_PAGES.checking);
    case "waiting":
      return { ...waits(CONNECTION_PAGES.waiting), keys: [{ label: KEYS.help, does: "help" }] };
    case "terms": {
      const { noBrowser = false, again } = screen;
      return {
        heading: TERMS_PAGE.heading,
        body: noBrowser ? TERMS_NO_BROWSER : TERMS_PAGE.body,
        band: noBrowser,
        announce: noBrowser ? "alert" : null,
        again,
        keys: [
          { label: KEYS.terms, does: "terms" },
          { label: KEYS.privacy, does: "privacy" },
        ],
        second: [{ label: KEYS.agree, does: "agree", main: true }],
      };
    }
    case "start":
      return {
        ...START_PAGE,
        logo: true,
        announce: null,
        keys: [
          { label: KEYS.start, does: "next" },
          { label: KEYS.haveId, does: "haveId" },
        ],
      };
    case "step":
      return stepPage(screen);
    case "help":
      return helpPage(screen);
    case "box": {
      const { failure, change } = screen;
      const wrong = failure && isBoxFailure(failure) ? BOX_TEXTS[failure] : null;
      const text = change ? CHANGE_BOX_PAGE : BOX_PAGE;
      return {
        heading: text.heading,
        step: change ? undefined : STEP_COUNT,
        body: wrong ?? text.body,
        announce: wrong ? "alert" : null,
        band: wrong !== null,
        box: true,
        lit: "id",
        foot: { left: BACK, right: [{ label: text.key, does: "connect" }] },
      };
    }
    case "failure": {
      // Only a new Client ID helps one that Spotify no longer knows.
      const does = screen.code === "CLIENT_ID_UNKNOWN" ? "setUpAgain" : screen.again;
      return page(screen.again === "logout" ? LOGOUT_FAILED : failurePage(screen.code), does, "alert");
    }
    case "connect":
      return page(CONNECTION_PAGES.connect, "connect");
    case "ended":
      return page(CONNECTION_PAGES.connectAgain, "connect");
    case "unknown_client_id":
      return page(CONNECTION_PAGES.setUpAgain, "setUpAgain");
  }
}
