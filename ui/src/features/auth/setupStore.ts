/**
 * The pages the listener opens over the session screen, the guide and the box: which one, what is in the box and how
 * the latest connection failed. In memory only, and nothing here is ever logged or written: the box may hold a secret pasted by mistake.
 */
import type { ErrorCode } from "../../ipc/bindings/ErrorCode";
import { elepePagesApi, spotifyPagesApi } from "../../ipc/client";
import type { AuthViewState } from "./authState";
import type { AuthStore, LoginEnd } from "./authStore";
import { copyText } from "./clipboard";
import { DASHBOARD_ADDRESS, isBoxFailure, REDIRECT_ADDRESS } from "./setupTexts";

/** A page of the set up: the start page, steps 1 to 4, the box, which is step 5, and the two pages of help. */
export type SetupPage = "start" | "step-1" | "step-2" | "step-3" | "step-4" | "box" | "help-1" | "help-2";

/** Where the box was opened from, which is where its Back leads; from Settings it is a change and has no step number. */
export type BoxFrom = "start" | "step-4" | "session" | "settings";

export interface SetupState {
  /** The open page, or null for what the session says. */
  page: SetupPage | null;
  /** Read only while the box is open. */
  from: BoxFrom;
  /** What is in the box. */
  text: string;
  /** How the latest connection failed, told on the open page or on a page of its own. */
  failure: ErrorCode | null;
  /**
   * A check refused the Client ID in force and nothing shows that it was ever
   * good, so the session's unknown ID must not be told as "no longer known".
   */
  neverWorked: boolean;
  /**
   * The listener agreed to the terms of use, which comes before the guide. Not written anywhere: a copy that has a
   * Client ID got it after this, and one that has none asks again.
   */
  agreed: boolean;
  /** How the latest Copy of the open page went. */
  copied: "yes" | "no" | null;
  /** The browser did not open a page. For Spotify's, the page then shows its address. */
  noBrowser: boolean;
  /** How many times in a row it did not, on this page, so that each one is told. */
  refusals: number;
}

export const emptySetup: SetupState = {
  page: null,
  from: "session",
  text: "",
  failure: null,
  neverWorked: false,
  agreed: false,
  copied: null,
  noBrowser: false,
  refusals: 0,
};

/**
 * What a press on the Client ID row of Settings does: say why the ID cannot be
 * changed now (`connected`, `record`), show the connection under way, or open
 * the box to change it.
 */
export type ClientIdRow = "connected" | "record" | "connecting" | "change";

export function clientIdRow(session: AuthViewState["kind"], recordOn: boolean): ClientIdRow {
  if (session === "connected") return "connected";
  // With a record on, the session screen is behind it: there is nothing to show until it is put back.
  if (recordOn) return "record";
  return session === "connecting" ? "connecting" : "change";
}

/** What the keys of the guide reach outside the app. */
export interface GuideActions {
  openDashboard(): Promise<void>;
  openTerms(): Promise<void>;
  openPrivacy(): Promise<void>;
  /** Writes on the clipboard, and says whether it worked. */
  copy(text: string): Promise<boolean>;
}

const OUTSIDE: GuideActions = { ...elepePagesApi, openDashboard: spotifyPagesApi.openDashboard, copy: copyText };

/** The guide in order: each page's forward key leads to the next one, and its Back to the one before. */
const GUIDE: SetupPage[] = ["start", "step-1", "step-2", "step-3", "step-4", "box"];

/** An observable holder of the set up, usable with `useSyncExternalStore`. */
export interface SetupStore {
  getState(): SetupState;
  subscribe(listener: () => void): () => void;
  /** Opens the terms of use in the browser. */
  openTerms(): Promise<void>;
  /** Opens the privacy page in the browser. */
  openPrivacy(): Promise<void>;
  /** "I agree": the guide can start. */
  agree(): void;
  /** The start page, for a listener who has to set up again. */
  openStart(): void;
  /** The forward key of the start page and of steps 1 to 4. */
  next(): void;
  /** "I have a Client ID": step 5 straight from the start page. */
  haveId(): void;
  /** The box as a change of Client ID, from Settings. With no Client ID, only for a listener who agreed. */
  openChange(): void;
  /** Goes back one page, or leaves the open page, and changes nothing else. */
  back(): void;
  type(text: string): void;
  /** Ends the wait for the browser and opens the first page of help. */
  help(): Promise<void>;
  /** Opens Spotify's page in the browser. */
  openPage(): Promise<void>;
  /** Copies the text that the open page shows. */
  copy(): Promise<void>;
  /** Connects: with the box's text while the box is open, with the Client ID in force otherwise. */
  connect(): Promise<void>;
}

export function createSetupStore(
  auth: Pick<AuthStore, "getState" | "subscribe" | "login" | "cancel">,
  outside: GuideActions = OUTSIDE,
): SetupStore {
  let state = emptySetup;
  const listeners = new Set<() => void>();
  // The number of the latest press: how an older one ended changes nothing.
  let attempt = 0;
  // The press whose wait the help ended: how it ends must not take the help away.
  let helped = 0;
  // Counts the pages shown: an answer of the browser or the clipboard that arrives on another one changes nothing.
  let visit = 0;

  const set = (next: SetupState) => {
    if (next.page !== state.page) visit += 1;
    state = next;
    listeners.forEach((listener) => listener());
  };
  const reset = () => {
    if (state !== emptySetup) set(emptySetup);
  };
  /** Nothing open. What was learned of the ID and the agreement stay. */
  const blank = (): SetupState => ({ ...emptySetup, neverWorked: state.neverWorked, agreed: state.agreed });
  /** No page, no failure and no text. */
  const leave = () => set(blank());
  /** Opens a page with an empty box and no failure. */
  const open = (page: SetupPage, from: BoxFrom = "session") =>
    set({ ...blank(), page, from });
  /** Opens a page in the browser, and says on the one that shows when it did not open. */
  const browse = async (openIt: () => Promise<void>) => {
    const at = visit;
    try {
      await openIt();
      // A page that opens clears the failure, and with it what was copied of it.
      if (at === visit && state.noBrowser) set({ ...state, noBrowser: false, refusals: 0, copied: null });
    } catch {
      if (at === visit) set({ ...state, noBrowser: true, refusals: state.refusals + 1, copied: null });
    }
  };

  auth.subscribe(() => {
    if (auth.getState().kind === "connected") reset();
  });

  const ended = (end: LoginEnd, fromBox: boolean, press: number) => {
    if (end.kind === "connected") reset();
    // While Spotify was only being asked nothing changed, so the page stays as it was.
    else if (end.kind === "cancelled" && end.at !== "checking" && press !== helped) leave();
    else if (end.kind === "failed") {
      const { code } = end;
      if (fromBox && isBoxFailure(code)) {
        // A refused text is removed; one that was not judged stays.
        const refused = code === "CLIENT_ID_EMPTY" || code === "CLIENT_ID_SHAPE" || code === "CLIENT_ID_UNKNOWN";
        set({ ...state, text: refused ? "" : state.text, failure: code });
      } else if (code === "CLIENT_ID_UNKNOWN" && (state.neverWorked || !end.worked)) {
        // No ID was entered, and this one never worked: the box says that Spotify does not know it, and takes another.
        set({ ...blank(), page: "box", failure: code, neverWorked: true });
      } else if (code === "MISSING_CLIENT_ID") leave();
      else set({ ...blank(), failure: code });
    }
  };

  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    openTerms: () => browse(outside.openTerms),
    openPrivacy: () => browse(outside.openPrivacy),
    agree() {
      // The page changes though none is open, so a browser that fails late is not told on the next one.
      visit += 1;
      set({ ...blank(), agreed: true });
    },
    openStart: () => open("start"),
    next() {
      // With no page open the start page is the one that shows, for a missing ID.
      if (state.page === "help-1") return open("help-2");
      const at = GUIDE.indexOf(state.page ?? "start");
      const page = GUIDE[at + 1];
      if (page) open(page, page === "box" ? "step-4" : "session");
    },
    haveId: () => open("box", "start"),
    openChange() {
      if (auth.getState().kind === "missing_client_id" && !state.agreed) leave();
      else open("box", "settings");
    },
    back() {
      const { page, from } = state;
      if (page === "box" && (from === "start" || from === "step-4")) return open(from);
      if (page === "help-2") return open("help-1");
      const at = page && page !== "box" ? GUIDE.indexOf(page) : -1;
      if (at > 0) open(GUIDE[at - 1]!);
      else leave();
    },
    type: (text) => set({ ...state, text }),
    async help() {
      if (auth.getState().kind !== "connecting") return;
      const before = state;
      // Opened before the cancel, under the waiting page, so that no other page shows in between.
      helped = attempt;
      open("help-1");
      await auth.cancel();
      // A cancel that was refused leaves the wait as it was, with nothing behind it.
      if (auth.getState().kind === "connecting") {
        helped = 0;
        set(before);
      }
    },
    openPage: () => browse(outside.openDashboard),
    async copy() {
      const at = visit;
      const { noBrowser } = state;
      // Nothing waits before the write, which has to be part of the key press.
      const done = await outside.copy((noBrowser ? DASHBOARD_ADDRESS : REDIRECT_ADDRESS).join(""));
      if (at === visit && noBrowser === state.noBrowser) set({ ...state, copied: done ? "yes" : "no" });
    },
    async connect() {
      if (auth.getState().kind === "connecting") return;
      const mine = ++attempt;
      const fromBox = state.page === "box";
      const end = await auth.login(fromBox ? state.text : undefined);
      if (mine === attempt) ended(end, fromBox, mine);
    },
  };
}
