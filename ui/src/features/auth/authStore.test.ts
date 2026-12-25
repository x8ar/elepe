import type { AuthSnapshot } from "../../ipc/bindings/AuthSnapshot";
import type { IpcError } from "../../ipc/bindings/IpcError";
import type { LoginAnswer } from "../../ipc/bindings/LoginAnswer";
import { IpcFailure } from "../../ipc/errors";
import type { AuthViewState } from "./authState";
import { createAuthStore, type AuthApi } from "./authStore";

interface Deferred {
  promise: Promise<LoginAnswer>;
  resolve(value: LoginAnswer): void;
  reject(reason: unknown): void;
}

function deferred(): Deferred {
  let resolve: Deferred["resolve"] = () => undefined;
  let reject: Deferred["reject"] = () => undefined;
  const promise = new Promise<LoginAnswer>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const connected: LoginAnswer = { outcome: "connected", auth: { state: "logged_in", account: null } };

interface CountingApi extends AuthApi {
  calls: { status: number; login: number; logout: number; cancel: number };
}

/** A logged-out backend that counts calls; `overrides` replace single methods. */
function fakeApi(overrides: Partial<AuthApi> = {}): CountingApi {
  const calls = { status: 0, login: 0, logout: 0, cancel: 0 };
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
    cancel: () => {
      calls.cancel += 1;
      return Promise.resolve();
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
    expect(api.calls).toEqual({ status: 0, login: 0, logout: 0, cancel: 0 });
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

const signedIn = { state: "logged_in", account: null } as const;
const cancelled: LoginAnswer = { outcome: "cancelled", at: "waiting" };

const failure = (code: IpcError["code"]) => new IpcFailure({ code, message: "No luck.", retryable: true });

/** A store whose logins answer when the test says, and whose cancel does too. */
function waiting(overrides: Partial<AuthApi> = {}) {
  const logins: Deferred[] = [];
  let free: () => void = () => undefined;
  const api = fakeApi({
    login: () => {
      const next = deferred();
      logins.push(next);
      return next.promise;
    },
    cancel: () => new Promise<void>((resolve) => (free = resolve)),
    ...overrides,
  });
  return { api, store: createAuthStore(api), logins, free: () => free() };
}

describe("auth store cancel", () => {
  it("returns to the connect screen with no error, only once the cancel has answered", async () => {
    const { store, logins, free } = waiting();
    const running = store.login();

    const cancelling = store.cancel();
    expect(store.getState()).toEqual({ kind: "connecting" });
    free();
    await cancelling;

    expect(store.getState()).toEqual({ kind: "logged_out" });
    logins[0]!.resolve(cancelled);
    await running;
    expect(store.getState()).toEqual({ kind: "logged_out" });
  });

  it("does not ask for the status of the session, because the login's own answer tells it", async () => {
    const { api, store, free } = waiting();
    void store.login();

    const cancelling = store.cancel();
    free();
    await cancelling;

    expect(api.calls.status).toBe(0);
  });

  it("does nothing when no login is under way", async () => {
    const api = fakeApi();
    const store = createAuthStore(api);
    await store.refresh();

    await store.cancel();

    expect(api.calls.cancel).toBe(0);
    expect(store.getState()).toEqual({ kind: "logged_out" });
  });

  it.each([
    ["a cancelled answer", (login: Deferred) => login.resolve(cancelled)],
    ["a failure", (login: Deferred) => login.reject(failure("NETWORK"))],
  ])("%s of an older attempt changes nothing", async (_label, answer) => {
    const { store, logins, free } = waiting();
    const first = store.login();
    const cancelling = store.cancel();
    free();
    await cancelling;
    const second = store.login();

    answer(logins[0]!);
    await first;

    expect(store.getState()).toEqual({ kind: "connecting" });
    logins[1]!.resolve(connected);
    await second;
    expect(store.getState()).toEqual({ kind: "connected", account: null });
  });

  it("shows a session that connected before the cancel reached it", async () => {
    const { store, logins, free } = waiting();
    const running = store.login();
    const cancelling = store.cancel();
    free();
    await cancelling;

    logins[0]!.resolve(connected);
    await running;

    expect(store.getState()).toEqual({ kind: "connected", account: null });
  });

  it("stays waiting, so that Cancel can be pressed again, when the cancel itself does not get through", async () => {
    const { store } = waiting({ cancel: () => Promise.reject(failure("UNEXPECTED")) });
    void store.login();

    await store.cancel();

    expect(store.getState()).toEqual({ kind: "connecting" });
  });

  it("a login already in progress changes nothing", async () => {
    const { store, logins } = waiting();
    const listener = vi.fn();
    const running = store.login();
    store.subscribe(listener);

    logins[0]!.reject(failure("LOGIN_IN_PROGRESS"));
    await running;

    expect(store.getState()).toEqual({ kind: "connecting" });
    expect(listener).not.toHaveBeenCalled();
  });

  it.each([
    [{ state: "logged_out" } as const, { kind: "logged_out" }],
    [signedIn, { kind: "connected", account: null }],
  ])("after a login in progress, a cancel asks where the session stands: %o", async (snapshot, expected) => {
    let asked = 0;
    const { store, logins, free } = waiting({
      status: () => {
        asked += 1;
        return Promise.resolve(snapshot);
      },
    });
    const running = store.login();
    logins[0]!.reject(failure("LOGIN_IN_PROGRESS"));
    await running;

    const cancelling = store.cancel();
    free();
    await cancelling;

    expect(asked).toBe(1);
    expect(store.getState()).toEqual(expected);
  });
});

describe("auth store try again", () => {
  it.each(["LOGIN_TIMEOUT", "BROWSER_UNAVAILABLE", "NETWORK", "LOGIN_PORT_UNAVAILABLE"] as const)(
    "after %s connects again with one press",
    async (code) => {
      const { api, store, logins } = waiting();
      const running = store.login();
      logins[0]!.reject(failure(code));
      await running;

      const again = store.retry();
      expect(store.getState()).toEqual({ kind: "connecting" });
      logins[1]!.resolve(connected);
      await again;

      expect(store.getState()).toEqual({ kind: "connected", account: null });
      expect(api.calls.status).toBe(0);
    },
  );

  it("after a failed status read asks again, and starts no login", async () => {
    let asked = 0;
    const api = fakeApi({
      status: () => {
        asked += 1;
        return asked === 1 ? Promise.reject(failure("NETWORK")) : Promise.resolve(signedIn);
      },
    });
    const store = createAuthStore(api);
    await store.refresh();

    await store.retry();

    expect(asked).toBe(2);
    expect(api.calls.login).toBe(0);
    expect(store.getState()).toEqual({ kind: "connected", account: null });
  });

  it("after a failed logout asks where the session stands, and starts no login", async () => {
    const api = fakeApi({ logout: () => Promise.reject(failure("NETWORK")) });
    const store = createAuthStore(api);
    await store.login();
    await store.logout();

    await store.retry();

    expect(api.calls.login).toBe(1);
    expect(api.calls.status).toBe(1);
  });
});

/** A store whose session events the test sends. */
function listening(api: AuthApi) {
  let handler: (snapshot: AuthSnapshot) => void = () => undefined;
  const unlisten = vi.fn();
  const store = createAuthStore(api, (next) => {
    handler = next;
    return Promise.resolve(unlisten);
  });
  const stop = store.listen();
  return { store, stop, unlisten, send: (snapshot: AuthSnapshot) => handler(snapshot) };
}

describe("auth store follows the session", () => {
  it("shows a change nobody asked for", async () => {
    const { store, send } = listening(fakeApi({ status: () => Promise.resolve(signedIn) }));
    await store.refresh();

    send({ state: "logged_out" });

    expect(store.getState()).toEqual({ kind: "logged_out" });
  });

  it("stops listening, also when it is stopped before the subscription exists", async () => {
    const late = listening(fakeApi());
    late.stop();
    await Promise.resolve();
    expect(late.unlisten).toHaveBeenCalledTimes(1);

    const early = listening(fakeApi());
    await Promise.resolve();
    early.stop();
    expect(early.unlisten).toHaveBeenCalledTimes(1);
  });

  it("still follows the answers when the event cannot be heard", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const store = createAuthStore(fakeApi(), () => Promise.reject(new Error("no events")));
    store.listen();

    await store.refresh();
    expect(store.getState()).toEqual({ kind: "logged_out" });
    await store.login();

    expect(store.getState()).toEqual({ kind: "connected", account: null });
    vi.restoreAllMocks();
  });
});
