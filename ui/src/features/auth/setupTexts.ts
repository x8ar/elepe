/**
 * The words of the guide, the box for the Client ID, the connection and its failures, as approved on 2026-12-25. They
 * are kept together so that another language can be added later: no sentence is built from pieces.
 */
import type { ErrorCode } from "../../ipc/bindings/ErrorCode";

/**
 * Spotify's own labels, used by name in the texts and in the drawings, so that a change at Spotify is one line. The
 * no-break space keeps a label of two words on one row.
 */
export const CREATE_APP_LABEL = "Create\u00a0app";
export const APP_NAME_LABEL = "App name";
export const APP_DESCRIPTION_LABEL = "App description";
export const REDIRECT_URI_LABEL = "Redirect\u00a0URI";
export const ADD_LABEL = "Add";
export const SAVE_LABEL = "Save";
export const EDIT_LABEL = "Edit";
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
  start: "Start",
  next: "Next",
  open: "Open the page",
  copy: "Copy",
  help: "Spotify shows an error",
  terms: "Terms of use",
  privacy: "Privacy",
  agree: "I agree",
} as const;

/** The texts that a copy key puts on the clipboard, as the rows they are shown on: the clipboard gets one line. */
export const REDIRECT_ADDRESS = ["http://127.0.0.1:8898", "/callback"] as const;
export const DASHBOARD_ADDRESS = ["https://developer.spotify.", "com/dashboard"] as const;

/** The row in Settings that changes the Client ID, which it never shows. */
export const SETTINGS_ROW = "Spotify Client ID";

/** The line at the end of Settings: why the Client ID cannot be changed now. It names it, because it is not beside its row. */
export const SETTINGS_LINE = {
  connected: `Log out to change your ${CLIENT_ID_LABEL}.`,
  record: `Put the record back to change your ${CLIENT_ID_LABEL}.`,
} as const;

/** A page of the guide, whose keys move between pages or act. */
export interface GuideText {
  heading: string;
  body: string;
  /** A second paragraph, apart from the first. */
  note?: string;
}

/** Before the guide: what the listener agrees to, as approved on 2027-01-01. Its keys open both pages in the browser. */
export const TERMS_PAGE: GuideText = {
  heading: "Before you start",
  body: "These two pages say how you may use Elepé and what it keeps.",
};

/** Takes the place of that text when the browser did not open. */
export const TERMS_NO_BROWSER = "Your browser did not open. Open it, then try again.";

export const START_PAGE: GuideText = {
  heading: "Welcome to Elepé",
  body: "Spotify asks each listener to register once. It takes a few minutes and needs Spotify Premium.",
};

/** Steps 1 to 4. Step 5 is the box, `BOX_PAGE`. */
export const STEP_PAGES: readonly GuideText[] = [
  {
    heading: "Open Spotify",
    body: `Log in and press "${CREATE_APP_LABEL}".`,
    note: "Accept Spotify's terms if it asks.",
  },
  // "Elepe" has no accent here on purpose, and only here: the listener types this name at Spotify, and a US keyboard
  // cannot type the accent. Do not correct it.
  { heading: "Name it", body: "Name it Elepe. Any description will do." },
  { heading: "Add this address", body: `Paste it in "${REDIRECT_URI_LABEL}" and press "${ADD_LABEL}".` },
  { heading: "Save", body: `Tick the box and press "${SAVE_LABEL}".` },
];

/** Step 1 when the browser did not open. */
export const NO_BROWSER_PAGE: GuideText = {
  heading: "Open Spotify",
  body: "Your browser did not open. Paste this address in it.",
};

/** The two pages of help, opened from the wait for the browser. */
export const HELP_PAGES: readonly GuideText[] = [
  { heading: "Check the address", body: `Open your app there and press "${EDIT_LABEL}". Add this address and save.` },
  { heading: "Check your account", body: "Use the Spotify account that made the app. It needs Premium." },
];

/** The number of a step, as it is seen and as a screen reader hears it. */
export const stepCount = (step: number, of: number) => `${step} of ${of}`;
export const stepSpoken = (step: number, of: number) => `Step ${step} of ${of}`;

export const COPIED = "Copied";
/** Takes the place of the page's text. */
export const NOT_COPIED = "Not copied. Select it and press Ctrl and C.";

/** What a drawing lights. */
export type Lit = "create" | "name" | "address" | "save" | "id";

/** The words beside what a drawing lights, a row each. `secret` is the dimmed one beside the Client ID. */
export const SKETCH_WORDS: Record<Lit | "secret", readonly string[]> = {
  create: [CREATE_APP_LABEL],
  name: [APP_NAME_LABEL, APP_DESCRIPTION_LABEL],
  address: [`${REDIRECT_URI_LABEL},`, `then ${ADD_LABEL}`],
  save: ["Tick the box,", `then ${SAVE_LABEL}`],
  id: [CLIENT_ID_LABEL],
  secret: [CLIENT_SECRET_LABEL],
};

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

/** The same box, opened from Settings to change the Client ID: its own words and no step number. */
export const CHANGE_BOX_PAGE: SetupText = {
  heading: "Change your Client ID",
  body: "Paste the new one here. Your shelf stays.",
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

/** A log out that failed: the login is still stored, so its key logs out again. */
export const LOGOUT_FAILED = failure("Still logged in", "Elepé could not log you out. Try again.");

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
