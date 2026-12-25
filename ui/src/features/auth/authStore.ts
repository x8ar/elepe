import type { AuthSnapshot } from "../../ipc/bindings/AuthSnapshot";
import type { LoginAnswer } from "../../ipc/bindings/LoginAnswer";
import { toIpcError } from "../../ipc/errors";
import { stateFromFailure, stateFromSnapshot, type AuthViewState } from "./authState";

/** The backend calls the auth store depends on. */
export interface AuthApi {
  status(): Promise<AuthSnapshot>;
  login(): Promise<LoginAnswer>;
  /** Ends the login under way, and answers once another one can start. */
  cancel(): Promise<void>;
  logout(): Promise<AuthSnapshot>;
}

/** An observable holder of the auth state, usable with `useSyncExternalStore`. */
export interface AuthStore {
  getState(): AuthViewState;
  subscribe(listener: () => void): () => void;
  /** Asks the backend where the session stands. */
  refresh(): Promise<void>;
  /** Starts the browser login; ignored while one is already running. */
  login(): Promise<void>;
  /** Cancels the login under way; ignored when there is none. */
  cancel(): Promise<void>;
  /** Does again what failed: the login, or else asking where the session stands. */
  retry(): Promise<void>;
  /** Deletes the stored session. */
  logout(): Promise<void>;
}

export function createAuthStore(api: AuthApi): AuthStore {
  let state: AuthViewState = { kind: "loading" };
  const listeners = new Set<() => void>();
  // The number of the latest login. A login that was cancelled has an older one.
  let attempt = 0;
  // The backend refused the latest login because one of its own is under way, so no answer will tell how that one ends.
  let elsewhere = false;
  let loginFailed = false;

  const set = (next: AuthViewState) => {
    state = next;
    listeners.forEach((listener) => listener());
  };

  /** Runs a backend call and stores whatever state results from it. */
  const run = async (call: () => Promise<AuthSnapshot>) => {
    loginFailed = false;
    try {
      set(stateFromSnapshot(await call()));
    } catch (raw) {
      set(stateFromFailure(toIpcError(raw)));
    }
  };

  const refresh = async () => {
    if (state.kind === "connecting") return;
    await run(() => api.status());
  };

  const login = async () => {
    if (state.kind === "connecting") return;
    const mine = ++attempt;
    elsewhere = false;
    loginFailed = false;
    set({ kind: "connecting" });
    try {
      const answer = await api.login();
      // A session that connected is told even late: the cancel came too late.
      if (answer.outcome === "connected") set(stateFromSnapshot(answer.auth));
      // A cancel is not a failure: the screen with the key to connect shows.
      else if (mine === attempt) set({ kind: "logged_out" });
    } catch (raw) {
      if (mine !== attempt) return;
      const error = toIpcError(raw);
      if (error.code === "LOGIN_IN_PROGRESS") {
        elsewhere = true;
        return;
      }
      loginFailed = true;
      set(stateFromFailure(error));
    }
  };

  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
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
      else set({ kind: "logged_out" });
    },
    retry: () => (loginFailed ? login() : refresh()),
    async logout() {
      await run(() => api.logout());
    },
  };
}
