/**
 * The pages the listener opens over the session screen: which one, what is in the box and how the latest connection
 * failed. In memory only, and nothing here is ever logged or written: the box may hold a secret pasted by mistake.
 */
import type { ErrorCode } from "../../ipc/bindings/ErrorCode";
import type { AuthStore, LoginEnd } from "./authStore";
import { isBoxFailure } from "./setupTexts";

export interface SetupState {
  /** The open page. Only the box until the guide arrives. */
  page: "box" | null;
  /** What is in the box. */
  text: string;
  /** How the latest connection failed, told on the open page or on a page of its own. */
  failure: ErrorCode | null;
  /**
   * A check refused the Client ID in force and nothing shows that it was ever
   * good, so the session's unknown ID must not be told as "no longer known".
   */
  neverWorked: boolean;
}

export const emptySetup: SetupState = { page: null, text: "", failure: null, neverWorked: false };

/** An observable holder of the set up, usable with `useSyncExternalStore`. */
export interface SetupStore {
  getState(): SetupState;
  subscribe(listener: () => void): () => void;
  openBox(): void;
  /** Leaves the open page and changes nothing else. */
  back(): void;
  type(text: string): void;
  /** Connects: with the box's text while the box is open, with the Client ID in force otherwise. */
  connect(): Promise<void>;
}

export function createSetupStore(auth: Pick<AuthStore, "getState" | "subscribe" | "login">): SetupStore {
  let state = emptySetup;
  const listeners = new Set<() => void>();
  // The number of the latest press: how an older one ended changes nothing.
  let attempt = 0;

  const set = (next: SetupState) => {
    state = next;
    listeners.forEach((listener) => listener());
  };
  const reset = () => {
    if (state !== emptySetup) set(emptySetup);
  };
  /** No page, no failure and no text. What was learned of the ID stays. */
  const leave = () => set({ ...emptySetup, neverWorked: state.neverWorked });

  auth.subscribe(() => {
    if (auth.getState().kind === "connected") reset();
  });

  const ended = (end: LoginEnd, fromBox: boolean) => {
    if (end.kind === "connected") reset();
    // While Spotify was only being asked nothing changed, so the page stays as it was.
    else if (end.kind === "cancelled" && end.at !== "checking") leave();
    else if (end.kind === "failed") {
      const { code } = end;
      if (fromBox && isBoxFailure(code)) {
        // A refused text is removed; one that was not judged stays.
        const refused = code === "CLIENT_ID_EMPTY" || code === "CLIENT_ID_SHAPE" || code === "CLIENT_ID_UNKNOWN";
        set({ ...state, text: refused ? "" : state.text, failure: code });
      } else if (code === "CLIENT_ID_UNKNOWN" && (state.neverWorked || !end.worked)) {
        // No ID was entered, and this one never worked: the box says that Spotify does not know it, and takes another.
        set({ page: "box", text: "", failure: code, neverWorked: true });
      } else if (code === "MISSING_CLIENT_ID") leave();
      else set({ ...emptySetup, neverWorked: state.neverWorked, failure: code });
    }
  };

  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    openBox: () => set({ ...emptySetup, neverWorked: state.neverWorked, page: "box" }),
    back: leave,
    type: (text) => set({ ...state, text }),
    async connect() {
      if (auth.getState().kind === "connecting") return;
      const mine = ++attempt;
      const fromBox = state.page === "box";
      const end = await auth.login(fromBox ? state.text : undefined);
      if (mine === attempt) ended(end, fromBox);
    },
  };
}
