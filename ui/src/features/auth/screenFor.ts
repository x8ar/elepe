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
  failurePage,
  isBoxFailure,
  KEYS,
  REDIRECT_ADDRESS,
  START_PAGE,
  STEP_PAGES,
  type SetupText,
} from "./setupTexts";

/** The steps of the guide, the box included. */
export const STEP_COUNT = 5;

export type Screen =
  | { kind: "loading" }
  | { kind: "checking" }
  | { kind: "waiting" }
  /** The guide: its start page and steps 1 to 4. */
  | { kind: "start" }
  | { kind: "step"; step: 1 | 2 | 3 | 4 }
  /** The box for the Client ID, step 5 or a change, with what went wrong from it, if anything. */
  | { kind: "box"; failure: ErrorCode | null; change: boolean }
  /** A failure on a page of its own. `again` is what its key does. */
  | { kind: "failure"; code: ErrorCode; again: "connect" | "status" }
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
  switch (setup.page) {
    case "box":
      return { kind: "box", failure: setup.failure, change: setup.from === "settings" };
    case "start":
      return { kind: "start" };
    case "step-1":
      return { kind: "step", step: 1 };
    case "step-2":
      return { kind: "step", step: 2 };
    case "step-3":
      return { kind: "step", step: 3 };
    case "step-4":
      return { kind: "step", step: 4 };
  }
  if (setup.failure) return { kind: "failure", code: setup.failure, again: "connect" };
  switch (session.kind) {
    case "logged_out":
      return { kind: "connect" };
    case "error":
      return { kind: "failure", code: session.code, again: "status" };
    case "unknown_client_id":
      return { kind: setup.neverWorked ? "connect" : "unknown_client_id" };
    case "missing_client_id":
      return { kind: "start" };
    default:
      return { kind: session.kind };
  }
}

/** A key of a page: its words, and what pressing it does. `back`, `next`, `haveId` and `cancel` move or leave. */
export interface ScreenKey {
  label: string;
  does: "connect" | "status" | "setUpAgain" | "back" | "next" | "haveId" | "cancel";
}

export interface ScreenPage {
  heading: string;
  /** Its number among the steps, at the right of the heading. */
  step?: number;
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
  /** The box for the Client ID, under the text. */
  box?: boolean;
  /** Under the content. */
  keys?: ScreenKey[];
  /** The bottom row: what leaves at the left, what goes on at the right. */
  foot?: { left?: ScreenKey; right?: ScreenKey };
}

const page = (
  { heading, body, key }: SetupText,
  does: ScreenKey["does"],
  announce: ScreenPage["announce"] = null,
): ScreenPage => ({ heading, body, announce, keys: [{ label: key, does }] });

const BACK: ScreenKey = { label: KEYS.back, does: "back" };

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
    case "start":
      return {
        ...START_PAGE,
        announce: null,
        keys: [
          { label: KEYS.start, does: "next" },
          { label: KEYS.haveId, does: "haveId" },
        ],
      };
    case "step": {
      const { step } = screen;
      return {
        ...STEP_PAGES[step - 1]!,
        step,
        announce: null,
        copy: step === 3 ? REDIRECT_ADDRESS : undefined,
        foot: { left: BACK, right: { label: KEYS.next, does: "next" } },
      };
    }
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
        foot: { left: BACK, right: { label: text.key, does: "connect" } },
      };
    }
    case "failure": {
      // Only a new Client ID helps one that Spotify no longer knows.
      const does = screen.code === "CLIENT_ID_UNKNOWN" ? "setUpAgain" : screen.again;
      return page(failurePage(screen.code), does, "alert");
    }
    case "connect":
      return page(CONNECTION_PAGES.connect, "connect");
    case "ended":
      return page(CONNECTION_PAGES.connectAgain, "connect");
    case "unknown_client_id":
      return page(CONNECTION_PAGES.setUpAgain, "setUpAgain");
  }
}
