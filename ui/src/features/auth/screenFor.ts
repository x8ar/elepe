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
  CONNECTION_PAGES,
  failurePage,
  isBoxFailure,
  KEYS,
  type SetupText,
} from "./setupTexts";

export type Screen =
  | { kind: "loading" }
  | { kind: "checking" }
  | { kind: "waiting" }
  /** The box for the Client ID, with what went wrong from it, if anything. */
  | { kind: "box"; failure: ErrorCode | null }
  /** A failure on a page of its own. `again` is what its key does. */
  | { kind: "failure"; code: ErrorCode; again: "connect" | "status" }
  | { kind: "missing_client_id" }
  | { kind: "connect" }
  | { kind: "ended" }
  | { kind: "unknown_client_id" };

/**
 * The first that applies: connected, which shows nothing; a connection under way; an open page or a failed
 * connection; and then what the session says.
 */
export function screenFor(session: AuthViewState, setup: SetupState): Screen | null {
  if (session.kind === "connected") return null;
  if (session.kind === "connecting") return { kind: session.step === "waiting" ? "waiting" : "checking" };
  if (setup.page === "box") return { kind: "box", failure: setup.failure };
  if (setup.failure) return { kind: "failure", code: setup.failure, again: "connect" };
  switch (session.kind) {
    case "logged_out":
      return { kind: "connect" };
    case "error":
      return { kind: "failure", code: session.code, again: "status" };
    case "unknown_client_id":
      return { kind: setup.neverWorked ? "connect" : "unknown_client_id" };
    default:
      return { kind: session.kind };
  }
}

/** A key of a page: its words, and what pressing it does. `back` and `cancel` move or leave; the rest act. */
export interface ScreenKey {
  label: string;
  does: "connect" | "status" | "openBox" | "back" | "cancel";
}

export interface ScreenPage {
  heading: string;
  /** Block text: it wraps, and its lines are counted by `wrapLines`, so it is a plain string. */
  body: string;
  /** `alert` interrupts assistive technology; `status` is announced politely. */
  announce: "status" | "alert" | null;
  /** The text took the place of another on a page that stays: it goes on the dark band. */
  band?: boolean;
  /** The box for the Client ID, under the text. */
  box?: boolean;
  /** Under the text. */
  key?: ScreenKey;
  /** The bottom row: what leaves at the left, what goes on at the right. */
  foot?: { left?: ScreenKey; right?: ScreenKey };
}

/** The missing ID's own words, until the guide takes their place. They name a variable, so they are not in the texts. */
const MISSING_CLIENT_ID = {
  heading: "Spotify client ID needed",
  body: "Set ELEPE_SPOTIFY_CLIENT_ID to the client ID of your Spotify app, then restart Elepé. The README explains how to create the app.",
};

const page = (
  { heading, body, key }: SetupText,
  does: ScreenKey["does"],
  announce: ScreenPage["announce"] = null,
): ScreenPage => ({ heading, body, announce, key: { label: key, does } });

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
      return waits(CONNECTION_PAGES.waiting);
    case "box": {
      const { failure } = screen;
      const wrong = failure && isBoxFailure(failure) ? BOX_TEXTS[failure] : null;
      return {
        heading: BOX_PAGE.heading,
        body: wrong ?? BOX_PAGE.body,
        announce: wrong ? "alert" : null,
        band: wrong !== null,
        box: true,
        foot: { left: { label: KEYS.back, does: "back" }, right: { label: BOX_PAGE.key, does: "connect" } },
      };
    }
    case "failure": {
      // Only a new Client ID helps one that Spotify no longer knows.
      const does = screen.code === "CLIENT_ID_UNKNOWN" ? "openBox" : screen.again;
      return page(failurePage(screen.code), does, "alert");
    }
    case "missing_client_id":
      return { ...MISSING_CLIENT_ID, announce: null, key: { label: KEYS.haveId, does: "openBox" } };
    case "connect":
      return page(CONNECTION_PAGES.connect, "connect");
    case "ended":
      return page(CONNECTION_PAGES.connectAgain, "connect");
    case "unknown_client_id":
      return page(CONNECTION_PAGES.setUpAgain, "openBox");
  }
}
