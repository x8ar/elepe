/**
 * The words of the update notice, the Updates page and the news, as approved on 2026-12-29. They are kept together so
 * that another language can be added later: no sentence is built from pieces.
 */
import type { UpdateProblem } from "../../ipc/bindings/UpdateProblem";

export const HEADINGS = {
  offer: "New version ready",
  downloading: "Getting it ready",
  installing: "Updating",
  updates: "Updates",
  news: "What's new",
} as const;

export const KEYS = {
  updateNow: "Update now",
  notNow: "Not now",
  skip: "Skip this version",
  look: "Look now",
  news: "What's new",
  notes: "Full notes on GitHub",
} as const;

/** The keys of the top bar: their names, and the words beside them. */
export const BAR_WORDS = { update: "Update", news: "What's new" } as const;

/** The row in Settings, with the version of this copy or the one on offer. */
export const SETTINGS_ROW = "Updates";
export const newVersion = (version: string) => `New: ${version}`;

/** What a screen reader hears for the Close key: the window's own Close is on screen with it. */
export const CLOSE_NAMES = { updates: "Close updates", news: "Close news" } as const;

export const TEXTS = {
  offer: "Elepé closes, updates and opens again by itself. Your shelf and history are kept.",
  underWay: "Elepé will close and open again by itself.",
  upToDate: "You have the newest version.",
  looking: "Looking for a new version...",
  lookFailed: "GitHub did not answer.",
  whenItLooks: "Elepé asks GitHub when you open it and once a day.",
  notesFailed: "Your browser did not open. Try again.",
  off: "This copy does not look for updates.",
} as const;

/** The size of a download, in whole megabytes. */
export const amount = (received: number, total: number) => `${received} of ${total} MB`;

const NOT_ARRIVED = "The new version did not arrive. Check your internet and try again.";
const NOT_SAFE = "The new version failed its safety check. Nothing was changed.";
const NOT_STARTED = "The update could not start. Check your disk space and try again.";

/** What each failure of an update says in place of the text of the notice. */
export const PROBLEMS: Record<UpdateProblem, string> = {
  sidePlaying: "A side is playing. Lift the needle, then update.",
  timedOut: NOT_ARRIVED,
  unreachable: NOT_ARRIVED,
  badAnswer: NOT_ARRIVED,
  tooLarge: NOT_ARRIVED,
  badSignature: NOT_SAFE,
  wrongVersion: NOT_SAFE,
  playerSilent: "Spotify did not answer. Try again in a moment.",
  historyNotWritten: "Your history could not be saved, so Elepé did not update. Try again.",
  notSaved: NOT_STARTED,
  notLaunched: NOT_STARTED,
  unknown: NOT_STARTED,
};

/**
 * What changed, by version: at most four short points each. A version that is
 * not here offers no news.
 */
export const NEWS: Readonly<Record<string, readonly string[]>> = {
  "1.1.0": [
    "Set up Spotify inside Elepé, step by step.",
    "Your shelf opens with far fewer requests to Spotify.",
    "Uninstalling keeps your shelf and history.",
    "Elepé tells you when a new version is ready.",
  ],
};
