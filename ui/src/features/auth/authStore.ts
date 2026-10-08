import type { AuthSnapshot } from "../../ipc/bindings/AuthSnapshot";
import { toIpcError } from "../../ipc/errors";
import { stateFromFailure, stateFromSnapshot, type AuthViewState } from "./authState";

/** The backend calls the auth store depends on. */
export interface AuthApi {
  status(): Promise<AuthSnapshot>;
  login(): Promise<AuthSnapshot>;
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
  /** Deletes the stored session. */
  logout(): Promise<void>;
}

export function createAuthStore(api: AuthApi): AuthStore {
  let state: AuthViewState = { kind: "loading" };
  const listeners = new Set<() => void>();

  const set = (next: AuthViewState) => {
    state = next;
    listeners.forEach((listener) => listener());
  };

  /** Runs a backend call and stores whatever state results from it. */
  const run = async (call: () => Promise<AuthSnapshot>) => {
    try {
      set(stateFromSnapshot(await call()));
    } catch (raw) {
      set(stateFromFailure(toIpcError(raw)));
    }
  };

  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    async refresh() {
      if (state.kind === "connecting") return;
      await run(() => api.status());
    },
    async login() {
      if (state.kind === "connecting") return;
      set({ kind: "connecting" });
      await run(() => api.login());
    },
    async logout() {
      await run(() => api.logout());
    },
  };
}
