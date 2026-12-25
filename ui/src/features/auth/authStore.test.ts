import type { LoginAnswer } from "../../ipc/bindings/LoginAnswer";
import { IpcFailure } from "../../ipc/errors";
import type { AuthViewState } from "./authState";
import { createAuthStore, type AuthApi } from "./authStore";

interface Deferred {
  promise: Promise<LoginAnswer>;
  resolve(value: LoginAnswer): void;
}

function deferred(): Deferred {
  let resolve: Deferred["resolve"] = () => undefined;
  const promise = new Promise<LoginAnswer>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

const connected: LoginAnswer = { outcome: "connected", auth: { state: "logged_in", account: null } };

interface CountingApi extends AuthApi {
  calls: { status: number; login: number; logout: number };
}

/** A logged-out backend that counts calls; `overrides` replace single methods. */
function fakeApi(overrides: Partial<AuthApi> = {}): CountingApi {
  const calls = { status: 0, login: 0, logout: 0 };
  return {
    calls,
    status: () => {
      calls.status += 1;
      return Promise.resolve({ state: "logged_out" });
    },
    login: () => {
      calls.login += 1;
      return Promise.resolve(connected);
    },
    logout: () => {
      calls.logout += 1;
      return Promise.resolve({ state: "logged_out" });
    },
    ...overrides,
  };
}

const denied = new IpcFailure({
  code: "LOGIN_DENIED",
  message: "Access was not granted in the browser.",
  retryable: true,
});

describe("auth store", () => {
  it("starts in loading and does not call the backend on its own", () => {
    const api = fakeApi();
    const store = createAuthStore(api);

    expect(store.getState()).toEqual({ kind: "loading" });
    expect(api.calls).toEqual({ status: 0, login: 0, logout: 0 });
  });

  it("refresh adopts the backend state", async () => {
    const logged = createAuthStore(
      fakeApi({ status: () => Promise.resolve({ state: "logged_in", account: null }) }),
    );
    const missing = createAuthStore(
      fakeApi({ status: () => Promise.resolve({ state: "missing_client_id" }) }),
    );

    await logged.refresh();
    await missing.refresh();

    expect(logged.getState()).toEqual({ kind: "connected", account: null });
    expect(missing.getState()).toEqual({ kind: "missing_client_id" });
  });

  it("keeps the account name of a connected session, from a refresh and from a login", async () => {
    const named = { state: "logged_in", account: "Fixture Listener" } as const;
    const refreshed = createAuthStore(fakeApi({ status: () => Promise.resolve(named) }));
    const loggedIn = createAuthStore(
      fakeApi({ login: () => Promise.resolve({ outcome: "connected", auth: named }) }),
    );

    await refreshed.refresh();
    await loggedIn.login();

    const expected = { kind: "connected", account: "Fixture Listener" };
    expect(refreshed.getState()).toEqual(expected);
    expect(loggedIn.getState()).toEqual(expected);
  });

  it("shows connecting while the browser login is pending, then connected", async () => {
    const pending = deferred();
    const store = createAuthStore(fakeApi({ login: () => pending.promise }));

    const running = store.login();
    expect(store.getState()).toEqual({ kind: "connecting" });
    pending.resolve(connected);
    await running;

    expect(store.getState()).toEqual({ kind: "connected", account: null });
  });

  it("ignores a second login while one is waiting for the browser", async () => {
    const pending = deferred();
    let started = 0;
    const store = createAuthStore(
      fakeApi({
        login: () => {
          started += 1;
          return pending.promise;
        },
      }),
    );

    const first = store.login();
    await store.login();
    pending.resolve(connected);
    await first;

    expect(started).toBe(1);
  });

  it("a cancelled login returns to the connect screen with no error", async () => {
    const store = createAuthStore(
      fakeApi({ login: () => Promise.resolve({ outcome: "cancelled", at: "waiting" }) }),
    );

    await store.login();

    expect(store.getState()).toEqual({ kind: "logged_out" });
  });

  it("returns to a recoverable denied state, and a retry can still succeed", async () => {
    let attempt = 0;
    const store = createAuthStore(
      fakeApi({
        login: () => {
          attempt += 1;
          return attempt === 1 ? Promise.reject(denied) : Promise.resolve(connected);
        },
      }),
    );

    await store.login();
    expect(store.getState()).toEqual({ kind: "denied" });
    await store.login();

    expect(store.getState()).toEqual({ kind: "connected", account: null });
  });

  it("turns an unexpected rejection into a generic error without leaking its text", async () => {
    const store = createAuthStore(
      fakeApi({ login: () => Promise.reject(new Error("token=SECRET-123")) }),
    );

    await store.login();

    const state = store.getState();
    expect(state).toEqual({ kind: "error", message: "Something went wrong.", retryable: false });
    expect(JSON.stringify(state)).not.toContain("SECRET-123");
  });

  it("logout goes to logged out and failures become an error state", async () => {
    const ok = createAuthStore(fakeApi());
    const failing = createAuthStore(
      fakeApi({
        logout: () =>
          Promise.reject(
            new IpcFailure({
              code: "CREDENTIAL_STORE",
              message: "The system credential store failed.",
              retryable: false,
            }),
          ),
      }),
    );

    await ok.login();
    expect(ok.getState()).toEqual({ kind: "connected", account: null });
    await ok.logout();
    await failing.logout();

    expect(ok.getState()).toEqual({ kind: "logged_out" });
    expect(failing.getState()).toEqual({
      kind: "error",
      message: "The system credential store failed.",
      retryable: false,
    });
  });

  it("a status check never overwrites a login in progress", async () => {
    const pending = deferred();
    const store = createAuthStore(fakeApi({ login: () => pending.promise }));

    const running = store.login();
    await store.refresh();

    expect(store.getState()).toEqual({ kind: "connecting" });
    pending.resolve(connected);
    await running;
  });

  it("notifies subscribers on every change and stops after unsubscribe", async () => {
    const store = createAuthStore(fakeApi());
    const seen: AuthViewState[] = [];
    const unsubscribe = store.subscribe(() => seen.push(store.getState()));

    await store.login();
    unsubscribe();
    await store.logout();

    expect(seen).toEqual([{ kind: "connecting" }, { kind: "connected", account: null }]);
  });
});
