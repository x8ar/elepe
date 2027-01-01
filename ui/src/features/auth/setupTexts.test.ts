// @vitest-environment node
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { ERROR_CODES } from "../../ipc/errors";
import {
  BOX_PAGE,
  BOX_TEXTS,
  CHANGE_BOX_PAGE,
  CONNECTION_PAGES,
  COPIED,
  DASHBOARD_ADDRESS,
  failurePage,
  HELP_PAGES,
  KEYS,
  LOGOUT_FAILED,
  NO_BROWSER_PAGE,
  NOT_COPIED,
  REDIRECT_ADDRESS,
  SKETCH_WORDS,
  START_PAGE,
  STEP_PAGES,
  TERMS_NO_BROWSER,
  TERMS_PAGE,
  type SetupText,
} from "./setupTexts";

/** A label of Spotify of two words, as the texts write it: a no-break space keeps it on one row. */
const ID = "Client\u00a0ID";
const SECRET = "Client\u00a0secret";

/** The guide's pages as one block of text each, its second paragraph included. */
const GUIDE: [string, SetupText][] = [
  ["terms", { ...TERMS_PAGE, key: `${KEYS.terms} ${KEYS.privacy} ${KEYS.agree}` }],
  ["terms-no-browser", { ...TERMS_PAGE, body: TERMS_NO_BROWSER, key: KEYS.agree }],
  ["start", { ...START_PAGE, key: `${KEYS.start} ${KEYS.haveId}` }],
  ...STEP_PAGES.map(({ heading, body, note }, at): [string, SetupText] => [
    `step-${at + 1}`,
    { heading, body: note ? `${body} ${note}` : body, key: KEYS.next },
  ]),
  ["no-browser", { ...NO_BROWSER_PAGE, key: KEYS.copy }],
  ["not-copied", { ...NO_BROWSER_PAGE, body: NOT_COPIED, key: KEYS.copy }],
  ["change", CHANGE_BOX_PAGE],
  ...HELP_PAGES.map(({ heading, body }, at): [string, SetupText] => [
    `help-${at + 1}`,
    { heading, body, key: KEYS.tryAgain },
  ]),
];

/** Every text of the file, a page each: what a listener reads under one heading. */
const PAGES: [string, SetupText][] = [
  ...GUIDE,
  ...Object.entries(CONNECTION_PAGES),
  ["box", BOX_PAGE],
  ...Object.entries(BOX_TEXTS).map(([code, body]): [string, SetupText] => [code, { ...BOX_PAGE, body }]),
  ...ERROR_CODES.map((code): [string, SetupText] => [code, failurePage(code)]),
  ["logout-failed", LOGOUT_FAILED],
];

const sentences = (text: string) => text.match(/[.?!…](?=\s|$)/g)?.length ?? 0;

describe("the words of the connection pages are the approved ones", () => {
  it.each([
    ["checking", "Checking with Spotify", "One moment…", "Cancel"],
    ["waiting", "Waiting for you", "Approve Elepé in your browser, then come back.", "Cancel"],
    ["connect", "Connect to Spotify", "Connect your account to see your shelf.", "Connect to Spotify"],
    ["connectAgain", "Connect again", "Spotify ends your login every six months. Your shelf is safe.", "Connect to Spotify"],
    ["setUpAgain", "Set up again", "Spotify no longer knows your Client ID. Your shelf is safe.", "Set up again"],
  ] as const)("%s", (name, heading, body, key) => {
    expect(CONNECTION_PAGES[name]).toEqual({ heading, body, key });
  });

  it("the box: step 5, and each of its failures", () => {
    expect(BOX_PAGE).toEqual({
      heading: "Paste your Client ID",
      body: `Copy "${ID}" from Spotify and paste it here.`,
      key: "Connect",
    });
    expect(BOX_TEXTS).toEqual({
      CLIENT_ID_EMPTY: "Paste your Client ID here first.",
      CLIENT_ID_SHAPE: "That is not a Client ID. Copy it again from Spotify.",
      CLIENT_ID_UNKNOWN: `Spotify does not know this code. Copy "${ID}", not "${SECRET}".`,
      NETWORK: "No connection to Spotify. Check your internet and try again.",
      CLIENT_ID_NOT_SAVED: "Elepé could not save it. Try again.",
    });
  });

  it.each([
    ["NETWORK", "No answer from Spotify", "Check your internet and try again."],
    ["BROWSER_UNAVAILABLE", "Your browser did not open", "Open your browser, then try again."],
    ["LOGIN_PORT_UNAVAILABLE", "Elepé is not ready", "Restart your computer and try again."],
    ["LOGIN_DENIED", "Not connected", "You did not approve Elepé. Try again when you like."],
    ["LOGIN_TIMEOUT", "Spotify did not answer", "Ten minutes passed. Try again when you are ready."],
    ["CREDENTIAL_STORE", "Your login was not kept", "Windows did not keep your login. Restart your computer and try again."],
    ["UNEXPECTED", "Something went wrong", "Elepé could not connect. Try again."],
    ["LOGIN_REJECTED", "Something went wrong", "Elepé could not connect. Try again."],
    ["SPOTIFY_REJECTED", "Something went wrong", "Elepé could not connect. Try again."],
    ["INVALID_CONFIG", "Something went wrong", "Elepé could not connect. Try again."],
  ] as const)("the failure of %s", (code, heading, body) => {
    expect(failurePage(code)).toEqual({ heading, body, key: "Try again" });
  });

  it("a log out that failed", () => {
    expect(LOGOUT_FAILED).toEqual({
      heading: "Still logged in",
      body: "Elepé could not log you out. Try again.",
      key: "Try again",
    });
  });

  it("names the keys as approved", () => {
    expect(KEYS).toEqual({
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
    });
  });
});

describe("the words of the guide are the approved ones", () => {
  it("the page before it, and a browser that does not open from there", () => {
    expect(TERMS_PAGE).toEqual({
      heading: "Before you start",
      body: "These two pages say how you may use Elepé and what it keeps.",
    });
    expect(TERMS_NO_BROWSER).toBe("Your browser did not open. Open it, then try again.");
  });

  it("the start page", () => {
    expect(START_PAGE).toEqual({
      heading: "Welcome to Elepé",
      body: "Spotify asks each listener to register once. It takes a few minutes and needs Spotify Premium.",
    });
  });

  it("steps 1 to 4; step 5 is the box", () => {
    expect(STEP_PAGES).toEqual([
      {
        heading: "Open Spotify",
        body: 'Log in and press "Create\u00a0app".',
        note: "Accept Spotify's terms if it asks.",
      },
      { heading: "Name it", body: "Name it Elepe. Any description will do." },
      { heading: "Add this address", body: 'Paste it in "Redirect\u00a0URI" and press "Add".' },
      { heading: "Save", body: 'Tick the box and press "Save".' },
    ]);
  });

  it("the two pages of help", () => {
    expect(HELP_PAGES).toEqual([
      { heading: "Check the address", body: 'Open your app there and press "Edit". Add this address and save.' },
      { heading: "Check your account", body: "Use the Spotify account that made the app. It needs Premium." },
    ]);
  });

  it("the box opened from Settings", () => {
    expect(CHANGE_BOX_PAGE).toEqual({
      heading: "Change your Client ID",
      body: "Paste the new one here. Your shelf stays.",
      key: "Connect",
    });
  });

  it("a browser that does not open, and the two answers of a copy", () => {
    expect(NO_BROWSER_PAGE).toEqual({
      heading: "Open Spotify",
      body: "Your browser did not open. Paste this address in it.",
    });
    expect(COPIED).toBe("Copied");
    expect(NOT_COPIED).toBe("Not copied. Select it and press Ctrl and C.");
  });

  it("shows each address on two rows that join into one line", () => {
    expect(REDIRECT_ADDRESS).toEqual(["http://127.0.0.1:8898", "/callback"]);
    expect(REDIRECT_ADDRESS.join("")).toBe("http://127.0.0.1:8898/callback");
    expect(DASHBOARD_ADDRESS).toEqual(["https://developer.spotify.", "com/dashboard"]);
    expect(DASHBOARD_ADDRESS.join("")).toBe("https://developer.spotify.com/dashboard");
  });

  it("names the places of the drawings by Spotify's labels", () => {
    expect(SKETCH_WORDS).toEqual({
      create: ["Create\u00a0app"],
      name: ["App name", "App description"],
      address: ["Redirect\u00a0URI,", "then Add"],
      save: ["Tick the box,", "then Save"],
      id: ["Client\u00a0ID"],
      secret: ["Client\u00a0secret"],
    });
  });

  it("asks for no API to choose and never for the secret", () => {
    for (const [name, { heading, body }] of PAGES) {
      expect(`${heading} ${body}`, name).not.toMatch(/\bAPI\b/);
      // The one text that names the secret says not to copy it.
      if (name !== "CLIENT_ID_UNKNOWN") expect(body, name).not.toMatch(/secret/i);
    }
  });

  it("writes Elepe, with no accent, only as the name to type in step 2", () => {
    const plain = PAGES.filter(([, { heading, body }]) => /Elepe\b/.test(`${heading} ${body}`));
    expect(plain.map(([name]) => name)).toEqual(["step-2"]);
    expect(STEP_PAGES[1]!.body).not.toMatch(/Spotify|Elepé/);
  });
});

describe("every code the connection can answer", () => {
  it("has a heading, a text that says what to do, and a key", () => {
    expect(ERROR_CODES).toContain("CLIENT_ID_UNKNOWN");
    for (const code of ERROR_CODES) {
      const { heading, body, key } = failurePage(code);
      expect(heading, code).not.toBe("");
      // What to do may be in the heading, as "Set up again" is.
      expect(`${heading} ${body}`, code).toMatch(/try again|restart|set up/i);
      expect(key, code).not.toBe("");
    }
  });
});

describe("plain words", () => {
  const banned = /\b(PKCE|token|port|loopback|environment variable|playlist)\b|ELEPE_/i;

  it.each(PAGES)("%s holds no banned word", (_name, { heading, body, key }) => {
    expect(`${heading} ${body} ${key}`).not.toMatch(banned);
  });

  it.each(PAGES)("%s holds at most two sentences", (_name, { body }) => {
    expect(sentences(body)).toBeGreaterThan(0);
    expect(sentences(body)).toBeLessThanOrEqual(2);
  });

  // The texts outside this file too: every source a release copy is built from, without its comments and imports.
  it("are all that any screen of the app can show", () => {
    const root = fileURLToPath(new URL("../..", import.meta.url));
    const sources = readdirSync(root, { recursive: true, encoding: "utf8" })
      .map((path) => path.replaceAll("\\", "/"))
      .filter((path) => /\.tsx?$/.test(path) && !/\.test\.|test-setup|testFixtures|^ipc\/bindings\//.test(path));
    expect(sources.length).toBeGreaterThan(40);
    for (const path of sources) {
      const code = readFileSync(`${root}/${path}`, "utf8")
        .replace(/\/\*[\s\S]*?\*\//g, "")
        .replace(/(^|\s)\/\/.*$/gm, "$1")
        .replace(/^import[\s\S]*?;$/gm, "");
      expect(banned.exec(code)?.[0], path).toBeUndefined();
    }
  });

  it("never cuts a label of Spotify in two", () => {
    for (const [name, { body }] of PAGES) {
      const quoted = body.match(/"[^"]*"/g) ?? [];
      for (const label of quoted) expect(label, name).not.toContain(" ");
    }
  });
});
