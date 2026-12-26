/**
 * The words of the connection, its failures and the box for the Client ID, as approved on 2026-12-25. They are kept
 * together so that another language can be added later: no sentence is built from pieces.
 */
import type { ErrorCode } from "../../ipc/bindings/ErrorCode";

/** Spotify's own labels. The no-break space keeps a label of two words on one row. */
export const CLIENT_ID_LABEL = "Client\u00a0ID";
export const CLIENT_SECRET_LABEL = "Client\u00a0secret";

export const KEYS = {
  connect: "Connect",
  connectToSpotify: "Connect to Spotify",
  back: "Back",
  cancel: "Cancel",
  tryAgain: "Try again",
  setUpAgain: "Set up again",
  haveId: "I have a Client ID",
} as const;

/** A page: its heading, its text and the key that does what comes next. */
export interface SetupText {
  heading: string;
  body: string;
  key: string;
}

export const CONNECTION_PAGES = {
  /** Also the try of a stored login and the end of a login: no browser is open for either. */
  checking: { heading: "Checking with Spotify", body: "One moment…", key: KEYS.cancel },
  waiting: { heading: "Waiting for you", body: "Approve Elepé in your browser, then come back.", key: KEYS.cancel },
  connect: {
    heading: "Connect to Spotify",
    body: "Connect your account to see your shelf.",
    key: KEYS.connectToSpotify,
  },
  connectAgain: {
    heading: "Connect again",
    body: "Spotify ends your login every six months. Your shelf is safe.",
    key: KEYS.connectToSpotify,
  },
  setUpAgain: {
    heading: "Set up again",
    body: "Spotify no longer knows your Client ID. Your shelf is safe.",
    key: KEYS.setUpAgain,
  },
} satisfies Record<string, SetupText>;

/** The box for the Client ID. */
export const BOX_PAGE: SetupText = {
  heading: "Paste your Client ID",
  body: `Copy "${CLIENT_ID_LABEL}" from Spotify and paste it here.`,
  key: KEYS.connect,
};

/** What takes the place of the text of the box when a connection from it fails. */
export const BOX_TEXTS = {
  CLIENT_ID_EMPTY: "Paste your Client ID here first.",
  CLIENT_ID_SHAPE: "That is not a Client ID. Copy it again from Spotify.",
  CLIENT_ID_UNKNOWN: `Spotify does not know this code. Copy "${CLIENT_ID_LABEL}", not "${CLIENT_SECRET_LABEL}".`,
  NETWORK: "No connection to Spotify. Check your internet and try again.",
  CLIENT_ID_NOT_SAVED: "Elepé could not save it. Try again.",
} satisfies Partial<Record<ErrorCode, string>>;

export type BoxFailure = keyof typeof BOX_TEXTS;

export const isBoxFailure = (code: ErrorCode): code is BoxFailure => Object.hasOwn(BOX_TEXTS, code);

const failure = (heading: string, body: string): SetupText => ({ heading, body, key: KEYS.tryAgain });

const ANYTHING_ELSE = failure("Something went wrong", "Elepé could not connect. Try again.");

/** The failures that have a page of their own; every other code shares the general one. */
const FAILURES: Partial<Record<ErrorCode, SetupText>> = {
  NETWORK: failure("No answer from Spotify", "Check your internet and try again."),
  BROWSER_UNAVAILABLE: failure("Your browser did not open", "Open your browser, then try again."),
  LOGIN_PORT_UNAVAILABLE: failure("Elepé is not ready", "Restart your computer and try again."),
  LOGIN_DENIED: failure("Not connected", "You did not approve Elepé. Try again when you like."),
  LOGIN_TIMEOUT: failure("Spotify did not answer", "Ten minutes passed. Try again when you are ready."),
  CREDENTIAL_STORE: failure(
    "Your login was not kept",
    "Windows did not keep your login. Restart your computer and try again.",
  ),
  CLIENT_ID_UNKNOWN: CONNECTION_PAGES.setUpAgain,
};

/** The page that tells a failure outside the box. */
export const failurePage = (code: ErrorCode): SetupText => FAILURES[code] ?? ANYTHING_ELSE;
