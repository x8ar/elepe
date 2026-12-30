import type { AuthSnapshot } from "../../ipc/bindings/AuthSnapshot";
import type { ErrorCode } from "../../ipc/bindings/ErrorCode";
import type { IpcError } from "../../ipc/bindings/IpcError";
import type { LoginAnswer } from "../../ipc/bindings/LoginAnswer";
import type { LoginMoment } from "../../ipc/bindings/LoginMoment";
import { toIpcError } from "../../ipc/errors";
import { onAuthChanged } from "../../ipc/events";
import { stateFromFailure, stateFromSnapshot, type AuthViewState } from "./authState";

/** The backend calls the auth store depends on. */
export interface AuthApi {
  status(): Promise<AuthSnapshot>;
  /** With the Client ID in force, or with `clientId` as entered. */
  login(clientId?: string): Promise<LoginAnswer>;
  /** Ends the login under way, and answers once another one can start. */
  cancel(): Promise<void>;
  logout(): Promise<AuthSnapshot>;
  /** Deletes everything about the listener, and then the stored session. */
  deleteEverything(): Promise<AuthSnapshot>;
}

/** Hears every change of the session, and resolves to what stops that. */
export type SessionEvents = (handler: (snapshot: AuthSnapshot) => void) => Promise<() => void>;

/** How a press that connects ended. */
export type LoginEnd =
  | { kind: "connected" }
  | { kind: "cancelled"; at: LoginMoment }
  /** `worked` is whether anything here shows that the Client ID in force was ever good. */
  | { kind: "failed"; code: ErrorCode; worked: boolean }
  /** This press leads nowhere of its own: another login is the one under way. */
  | { kind: "none" };

/** An observable holder of the auth state, usable with `useSyncExternalStore`. */
export interface AuthStore {
  getState(): AuthViewState;
  subscribe(listener: () => void): () => void;
  /** Follows the changes nobody here asked for, and returns what stops that. */
  listen(): () => void;
  /** Asks the backend where the session stands. */
  refresh(): Promise<void>;
  /**
   * Starts a connection; ignored while one is already running. A failed one puts
   * the screen of the press back, and how it failed is told by the answer.
   */
  login(clientId?: string): Promise<LoginEnd>;
  /** Cancels the login under way; ignored when there is none. */
  cancel(): Promise<void>;
  /** Deletes the stored session. */
  logout(): Promise<void>;
  /** Deletes everything and logs out. `false` is a failure, for the page that asked to tell: the session stays as it was. */
  deleteEverything(): Promise<boolean>;
}

export function createAuthStore(api: AuthApi, events: SessionEvents = onAuthChanged): AuthStore {
  let state: AuthViewState = { kind: "loading" };
  const listeners = new Set<() => void>();
  // The number of the latest login. A login that was cancelled has an older one.
  let attempt = 0;
  // The backend refused the latest login because one of its own is under way, so no answer will tell how that one ends.
  let elsewhere = false;
  // The screen the latest cancel left, so that only that one is taken back.
  let afterCancel: AuthViewState | undefined;
  // The newest snapshot, from an answer or from the event, and how many newer ones there have been.
  let last: AuthSnapshot | undefined;
  let heard = 0;
  // Whether this run has been connected, which proves the Client ID was good.
  let connected = false;

  const set = (next: AuthViewState) => {
    if (next.kind === "connected") connected = true;
    state = next;
    listeners.forEach((listener) => listener());
  };

  /** Keeps `snapshot` unless what is kept is newer, or as new and with the name. Returns what stands. */
  const keep = (snapshot: AuthSnapshot): AuthSnapshot => {
    if (last) {
      if (snapshot.revision < last.revision) return last;
      const unnamed = snapshot.state === "logged_in" && snapshot.account === null;
      if (snapshot.revision === last.revision && unnamed && last.state === "logged_in") return last;
    }
    if (!last || snapshot.revision > last.revision) heard += 1;
    last = snapshot;
    return snapshot;
  };

  /** Shows where the session stands, as it was asked for. */
  const show = (snapshot: AuthSnapshot) => {
    if (snapshot.state !== "logged_in" && snapshot.login) {
      // A login this store did not start, so no answer of its own will tell how it ends.
      elsewhere = true;
      set({ kind: "connecting", step: snapshot.login });
    } else set(stateFromSnapshot(snapshot));
  };

  /** A change nobody here asked for. */
  const changed = (snapshot: AuthSnapshot) => {
    const before = last;
    const now = keep(snapshot);
    if (now === before) return;
    if (state.kind === "connecting") {
      // A login of this store settles the screen with its own answer, unless it connected.
      if (now.state === "logged_in" || (elsewhere && !now.login)) set(stateFromSnapshot(now));
      else if (now.login && now.login !== state.step) set({ kind: "connecting", step: now.login });
      return;
    }
    // Only a change of what is seen: the steps of a login that has ended must not undo how it ended.
    const seen = (snapshot: AuthSnapshot) => JSON.stringify(stateFromSnapshot(snapshot));
    if (before && seen(before) === seen(now)) return;
    set(stateFromSnapshot(now));
  };

  /** Runs a backend call and stores whatever state results from it. */
  const run = async (call: () => Promise<AuthSnapshot>, failed = stateFromFailure) => {
    try {
      show(keep(await call()));
    } catch (raw) {
      set(failed(toIpcError(raw)));
    }
  };

  /** A failed log out leaves the session where it was, unless the failure has a state of its own. */
  const logoutFailed = (error: IpcError): AuthViewState => {
    const next = stateFromFailure(error);
    return next.kind === "error" ? { ...next, logout: true } : next;
  };

  const refresh = async () => {
    if (state.kind === "connecting") return;
    const asked = heard;
    try {
      show(keep(await api.status()));
    } catch (raw) {
      // A newer snapshot that arrived meanwhile is the better answer.
      if (last && heard !== asked) show(last);
      else set(stateFromFailure(toIpcError(raw)));
    }
  };

  const login = async (clientId?: string): Promise<LoginEnd> => {
    const none: LoginEnd = { kind: "none" };
    if (state.kind === "connecting") return none;
    const mine = ++attempt;
    // The screen the key was pressed on, and what had been heard by then.
    const from = state;
    const asked = heard;
    const goBack = () => set(from);
    elsewhere = false;
    set({ kind: "connecting" });
    try {
      const answer = await api.login(clientId);
      // A session that connected is told even late: the cancel came too late.
      if (answer.outcome === "connected") {
        set(stateFromSnapshot(keep(answer.auth)));
        return { kind: "connected" };
      }
      // A cancel is not a failure. While Spotify was only being asked nothing
      // changed, so the screen of the press shows; later, the one that connects.
      if (mine === attempt) {
        if (answer.at === "checking") goBack();
        else set({ kind: "logged_out" });
      } else if (answer.at === "checking" && mine + 1 === attempt && state === afterCancel) goBack();
      // A cancel counts one attempt more; a newer press counts two.
      return mine + 1 >= attempt ? { kind: "cancelled", at: answer.at } : none;
    } catch (raw) {
      if (mine !== attempt) return none;
      const error = toIpcError(raw);
      if (error.code === "LOGIN_IN_PROGRESS") {
        elsewhere = true;
        return none;
      }
      // The session says where it stands: the newest of it, or else the screen of the press.
      if (error.code === "MISSING_CLIENT_ID") set(stateFromFailure(error));
      else set(last && heard !== asked ? stateFromSnapshot(last) : from);
      const worked = connected || from.kind === "ended" || from.kind === "unknown_client_id";
      return { kind: "failed", code: error.code, worked };
    }
  };

  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    listen() {
      let active = true;
      let stop: (() => void) | undefined;
      // Subscribing is asynchronous: if it is no longer wanted by then, stop at once.
      events(changed)
        .then((unlisten) => {
          if (active) stop = unlisten;
          else unlisten();
        })
        .catch(() => {
          // The answers of the commands still carry the session.
          console.warn("Could not listen for Spotify session changes.");
        });
      return () => {
        active = false;
        stop?.();
      };
    },
    refresh,
    login,
    async cancel() {
      if (state.kind !== "connecting") return;
      const cancelled = attempt;
      try {
        await api.cancel();
      } catch {
        // The login goes on, and the key stays to be pressed again.
        return;
      }
      // The login's own answer may have arrived first and settled the screen.
      if (cancelled !== attempt || state.kind !== "connecting") return;
      attempt += 1;
      if (elsewhere) await run(() => api.status());
      else {
        // The login's own answer says when the cancel reached it, and may still
        // change this.
        afterCancel = { kind: "logged_out" };
        set(afterCancel);
      }
    },
    async logout() {
      await run(() => api.logout(), logoutFailed);
    },
    async deleteEverything() {
      try {
        show(keep(await api.deleteEverything()));
        return true;
      } catch {
        return false;
      }
    },
  };
}
