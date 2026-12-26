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

const connected: LoginAnswer = { outcome: "connected", auth: { revision: 1, login: null, state: "logged_in", account: null } };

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
      return Promise.resolve({ revision: 1, login: null, state: "logged_out", ended: false });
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
      return Promise.resolve({ revision: 1, login: null, state: "logged_out", ended: false });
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
      fakeApi({ status: () => Promise.resolve({ revision: 1, login: null, state: "logged_in", account: null }) }),
    );
    const missing = createAuthStore(
      fakeApi({ status: () => Promise.resolve({ revision: 1, login: null, state: "missing_client_id" }) }),
    );

    await logged.refresh();
    await missing.refresh();

    expect(logged.getState()).toEqual({ kind: "connected", account: null });
    expect(missing.getState()).toEqual({ kind: "missing_client_id" });
  });

  it("keeps the account name of a connected session, from a refresh and from a login", async () => {
    const named = { revision: 1, login: null, state: "logged_in", account: "Fixture Listener" } as const;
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
    expect(state).toEqual({ kind: "error", code: "UNEXPECTED", message: "Something went wrong.", retryable: false });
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
      code: "CREDENTIAL_STORE",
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

const signedIn = { revision: 1, login: null, state: "logged_in", account: null } as const;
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
    [{ revision: 1, login: null, state: "logged_out", ended: false } as const, { kind: "logged_out" }],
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

describe("auth store try again after the Client ID stopped being known", () => {
  it("asks where the session stands, also after an earlier login had failed", async () => {
    const api = fakeApi({ login: () => Promise.reject(failure("NETWORK")) });
    const { store, send } = listening(api);
    await store.refresh();
    await store.login();
    send(at(2, { state: "client_id_unknown" }));
    expect(store.getState()).toEqual({ kind: "unknown_client_id" });

    await store.retry();

    expect(api.calls.status).toBe(2);
  });
});

describe("auth store try again", () => {
  it.each([
    "LOGIN_TIMEOUT",
    "BROWSER_UNAVAILABLE",
    "NETWORK",
    "LOGIN_PORT_UNAVAILABLE",
    "CLIENT_ID_EMPTY",
    "CLIENT_ID_SHAPE",
    "CLIENT_ID_NOT_SAVED",
  ] as const)(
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

/** A snapshot of revision `revision`, with no login under way unless named. */
function at(revision: number, session: object, login: AuthSnapshot["login"] = null): AuthSnapshot {
  return { revision, login, ...session } as AuthSnapshot;
}
const out = { state: "logged_out", ended: false };
const ended = { state: "logged_out", ended: true };
const inside = (account: string | null) => ({ state: "logged_in", account });
const shownOut = { kind: "logged_out" };
const shownIn = (account: string | null) => ({ kind: "connected", account });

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

const answering = (snapshot: AuthSnapshot) => fakeApi({ status: () => Promise.resolve(snapshot) });

describe("auth store follows the session", () => {
  it("shows a change nobody asked for", async () => {
    const { store, send } = listening(answering(at(1, inside(null))));
    await store.refresh();

    send(at(2, ended));

    expect(store.getState()).toEqual({ kind: "ended" });
  });

  it("drops a snapshot older than the one it shows, from the event or from an answer", async () => {
    const { store, send } = listening(answering(at(2, out)));
    send(at(3, inside("Fixture Listener")));

    send(at(1, out));
    await store.refresh();

    expect(store.getState()).toEqual(shownIn("Fixture Listener"));
  });

  it("keeps a name it knows against the same revision without one, and takes one that arrives", async () => {
    const { store, send } = listening(answering(at(1, inside(null))));
    send(at(1, inside(null)));
    expect(store.getState()).toEqual(shownIn(null));
    send(at(1, inside("Fixture Listener")));

    await store.refresh();
    send(at(1, inside(null)));

    expect(store.getState()).toEqual(shownIn("Fixture Listener"));
  });

  it("does not show the failure of a status read that a newer snapshot overtook", async () => {
    let fail: () => void = () => undefined;
    const api = fakeApi({
      status: () =>
        new Promise<AuthSnapshot>((_, reject) => {
          fail = () => reject(failure("NETWORK"));
        }),
    });
    const { store, send } = listening(api);
    const asking = store.refresh();

    send(at(1, inside(null)));
    fail();
    await asking;

    expect(store.getState()).toEqual(shownIn(null));
  });

  it("keeps a failed login on screen when the events of that login arrive", async () => {
    let refuse: () => void = () => undefined;
    const api = fakeApi({
      status: () => Promise.resolve(at(1, out)),
      login: () =>
        new Promise<LoginAnswer>((_, reject) => {
          refuse = () => reject(denied);
        }),
    });
    const { store, send } = listening(api);
    await store.refresh();
    const running = store.login();

    send(at(2, out, "waiting"));
    expect(store.getState()).toEqual({ kind: "connecting", step: "waiting" });
    send(at(3, out, "finishing"));
    refuse();
    await running;
    send(at(4, out));

    expect(store.getState()).toEqual({ kind: "denied" });
  });

  it("leaves the waiting screen when a login it did not start ends", async () => {
    const { store, send } = listening(
      fakeApi({ login: () => Promise.reject(failure("LOGIN_IN_PROGRESS")) }),
    );
    await store.login();

    send(at(2, out, "finishing"));
    expect(store.getState()).toEqual({ kind: "connecting", step: "finishing" });
    send(at(3, out));

    expect(store.getState()).toEqual(shownOut);
  });

  it("shows the waiting screen when the session is asked while a login is under way", async () => {
    const { store, send } = listening(answering(at(2, out, "waiting")));

    await store.refresh();
    expect(store.getState()).toEqual({ kind: "connecting", step: "waiting" });
    send(at(3, inside(null)));

    expect(store.getState()).toEqual(shownIn(null));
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
    expect(store.getState()).toEqual(shownOut);
    await store.login();

    expect(store.getState()).toEqual(shownIn(null));
    vi.restoreAllMocks();
  });
});

describe("auth store with an unknown Client ID", () => {
  it("shows the set up again screen, and its key checks again with one press", async () => {
    const { api, store, logins } = waiting();
    const running = store.login();
    logins[0]!.reject(failure("CLIENT_ID_UNKNOWN"));
    await running;

    expect(store.getState()).toEqual({ kind: "unknown_client_id" });

    const again = store.retry();
    logins[1]!.resolve(connected);
    await again;

    expect(store.getState()).toEqual({ kind: "connected", account: null });
    expect(api.calls.status).toBe(0);
  });
});

describe("auth store cancel while checking", () => {
  const cancelled: LoginAnswer = { outcome: "cancelled", at: "checking" };
  const ended: AuthSnapshot = { revision: 1, login: null, state: "logged_out", ended: true };

  const atOnce = () => Promise.resolve();

  /** A store on the screen of an ended login, with a login under way. */
  async function pressed() {
    const made = waiting({ status: () => Promise.resolve(ended), cancel: atOnce });
    await made.store.refresh();
    const running = made.store.login();
    return { ...made, running };
  }

  it("returns to the screen it was pressed from, when the cancel answers first", async () => {
    const { store, logins, running } = await pressed();

    await store.cancel();
    logins[0]!.resolve(cancelled);
    await running;

    expect(store.getState()).toEqual({ kind: "ended" });
  });

  it("returns to it also when the login answers first", async () => {
    let answerCancel = () => {};
    const made = waiting({
      status: () => Promise.resolve(ended),
      cancel: () => new Promise<void>((resolve) => (answerCancel = resolve)),
    });
    await made.store.refresh();
    const running = made.store.login();
    const cancel = made.store.cancel();

    made.logins[0]!.resolve(cancelled);
    await running;
    answerCancel();
    await cancel;

    expect(made.store.getState()).toEqual({ kind: "ended" });
  });

  it("goes to the connect screen after a cancel at a later moment", async () => {
    const { store, logins, running } = await pressed();

    await store.cancel();
    logins[0]!.resolve({ outcome: "cancelled", at: "waiting" });
    await running;

    expect(store.getState()).toEqual({ kind: "logged_out" });
  });

  it("keeps a failed login's try again after a cancelled check of it", async () => {
    const { api, store, logins } = waiting({ cancel: atOnce });
    const first = store.login();
    logins[0]!.reject(failure("NETWORK"));
    await first;
    const failed = store.getState();
    const second = store.retry();
    await store.cancel();
    logins[1]!.resolve(cancelled);
    await second;

    expect(store.getState()).toEqual(failed);
    void store.retry();

    expect(logins).toHaveLength(3);
    expect(api.calls.status).toBe(0);
  });

  it("does not bring an old screen over a newer login", async () => {
    const { store, logins, running } = await pressed();
    await store.cancel();
    void store.login();

    logins[0]!.resolve(cancelled);
    await running;

    expect(store.getState()).toEqual({ kind: "connecting" });
  });
});

describe("auth store tells how a login ended", () => {
  it("sends the text as entered, and none when there is none", async () => {
    const sent: (string | undefined)[] = [];
    const store = createAuthStore(
      fakeApi({
        login: (clientId) => {
          sent.push(clientId);
          return Promise.resolve(cancelled);
        },
      }),
    );

    await store.login(" abc ");
    await store.login();

    expect(sent).toEqual([" abc ", undefined]);
  });

  it("answers connected, or cancelled with the moment", async () => {
    await expect(createAuthStore(fakeApi()).login()).resolves.toEqual({ kind: "connected" });
    await expect(
      createAuthStore(fakeApi({ login: () => Promise.resolve(cancelled) })).login(),
    ).resolves.toEqual({ kind: "cancelled", at: "waiting" });
  });

  it("answers the code of a failure, and that nothing shows the ID ever worked", async () => {
    const store = createAuthStore(fakeApi({ login: () => Promise.reject(failure("NETWORK")) }));
    await store.refresh();

    await expect(store.login()).resolves.toEqual({ kind: "failed", code: "NETWORK", worked: false });
  });

  it("says that it worked for a login that ended, an ID once known, or a session once connected", async () => {
    const reject = () => Promise.reject(failure("CLIENT_ID_UNKNOWN"));
    for (const session of [at(1, ended), at(1, { state: "client_id_unknown" })]) {
      const store = createAuthStore(fakeApi({ status: () => Promise.resolve(session), login: reject }));
      await store.refresh();
      await expect(store.login()).resolves.toMatchObject({ worked: true });
    }
    const store = createAuthStore(fakeApi({ status: () => Promise.resolve(signedIn), login: reject }));
    await store.refresh();
    await store.logout();
    await expect(store.login()).resolves.toMatchObject({ worked: true });
  });

  it("answers none for a press while one is under way, for one already in progress and for an older one", async () => {
    const { store, logins, free } = waiting();
    const first = store.login();
    await expect(store.login()).resolves.toEqual({ kind: "none" });
    const cancelling = store.cancel();
    free();
    await cancelling;
    const second = store.login();

    logins[0]!.reject(failure("NETWORK"));
    logins[1]!.reject(failure("LOGIN_IN_PROGRESS"));

    await expect(first).resolves.toEqual({ kind: "none" });
    await expect(second).resolves.toEqual({ kind: "none" });
  });

  it("follows the steps of its own login as they are told", async () => {
    const { store, send } = listening(fakeApi({ login: () => new Promise<LoginAnswer>(() => undefined) }));
    void store.login();

    send(at(2, out, "checking"));
    expect(store.getState()).toEqual({ kind: "connecting", step: "checking" });
    send(at(3, out, "trying"));
    send(at(4, out, "waiting"));

    expect(store.getState()).toEqual({ kind: "connecting", step: "waiting" });
  });
});
