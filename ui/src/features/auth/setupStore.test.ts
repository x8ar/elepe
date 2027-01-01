import type { ErrorCode } from "../../ipc/bindings/ErrorCode";
import type { AuthViewState } from "./authState";
import type { LoginEnd } from "./authStore";
import { clientIdRow, createSetupStore, emptySetup } from "./setupStore";

const ID = "0123456789abcdef0123456789abcdef";

const failed = (code: ErrorCode, worked = false): LoginEnd => ({ kind: "failed", code, worked });
const cancelled = (at: "checking" | "waiting"): LoginEnd => ({ kind: "cancelled", at });

/** An auth store whose logins answer when the test says, and every text they were sent. */
function fakeAuth() {
  let state: AuthViewState = { kind: "logged_out" };
  const listeners = new Set<() => void>();
  const sent: (string | undefined)[] = [];
  const answers: ((end: LoginEnd) => void)[] = [];
  const set = (next: AuthViewState) => {
    state = next;
    listeners.forEach((listener) => listener());
  };
  return {
    sent,
    set,
    getState: () => state,
    cancel: () => Promise.resolve(),
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    login(clientId?: string) {
      sent.push(clientId);
      set({ kind: "connecting" });
      return new Promise<LoginEnd>((resolve) =>
        answers.push((end) => {
          set({ kind: "logged_out" });
          resolve(end);
        }),
      );
    },
    answer: (at: number, end: LoginEnd) => answers[at]!(end),
  };
}

/** A store on the box, with `text` in it. */
function onTheBox(text = ID) {
  const auth = fakeAuth();
  const setup = createSetupStore(auth);
  setup.openChange();
  setup.type(text);
  return { auth, setup };
}

async function connect(setup: ReturnType<typeof createSetupStore>, auth: ReturnType<typeof fakeAuth>, end: LoginEnd) {
  const pressed = setup.connect();
  auth.answer(auth.sent.length - 1, end);
  await pressed;
}

describe("setupStore: the box", () => {
  it("starts with no page and an empty box, and opens it empty", () => {
    const setup = createSetupStore(fakeAuth());
    expect(setup.getState()).toEqual(emptySetup);
    expect(emptySetup.text).toBe("");

    setup.haveId();

    expect(setup.getState()).toMatchObject({ page: "box", text: "", failure: null });
  });

  it("calls nothing while the listener types, and tells its subscribers", () => {
    const auth = fakeAuth();
    const setup = createSetupStore(auth);
    const listener = vi.fn();
    setup.haveId();
    setup.subscribe(listener);

    setup.type("01");

    expect(setup.getState().text).toBe("01");
    expect(listener).toHaveBeenCalledTimes(1);
    expect(auth.sent).toEqual([]);
  });

  it("sends the text as it is, and no text from anywhere else", async () => {
    const { auth, setup } = onTheBox(` ${ID}\n`);
    await connect(setup, auth, failed("NETWORK"));
    setup.back();

    await connect(setup, auth, failed("NETWORK"));

    expect(auth.sent).toEqual([` ${ID}\n`, undefined]);
  });

  it("sends an empty box as an empty text", async () => {
    const { auth, setup } = onTheBox("");

    await connect(setup, auth, failed("CLIENT_ID_EMPTY"));

    expect(auth.sent).toEqual([""]);
    expect(setup.getState()).toMatchObject({ page: "box", failure: "CLIENT_ID_EMPTY" });
  });

  it("Back leaves it, and forgets the text and the failure", async () => {
    const { auth, setup } = onTheBox();
    await connect(setup, auth, failed("NETWORK"));

    setup.back();

    expect(setup.getState()).toEqual(emptySetup);
  });

  it.each(["CLIENT_ID_SHAPE", "CLIENT_ID_UNKNOWN"] as const)("removes a text refused with %s", async (code) => {
    const { auth, setup } = onTheBox("not an ID");

    await connect(setup, auth, failed(code));

    expect(setup.getState()).toMatchObject({ page: "box", text: "", failure: code });
  });

  it.each(["NETWORK", "CLIENT_ID_NOT_SAVED"] as const)("keeps a text that was not judged: %s", async (code) => {
    const { auth, setup } = onTheBox();

    await connect(setup, auth, failed(code));

    expect(setup.getState()).toMatchObject({ page: "box", text: ID, failure: code });
  });

  it.each(["LOGIN_TIMEOUT", "LOGIN_DENIED", "BROWSER_UNAVAILABLE", "CREDENTIAL_STORE"] as const)(
    "leaves the box for %s, which came after the ID was accepted, and keeps no text",
    async (code) => {
      const { auth, setup } = onTheBox();

      await connect(setup, auth, failed(code));

      expect(setup.getState()).toEqual({ ...emptySetup, failure: code });
    },
  );
});

describe("setupStore: the guide", () => {
  const pageOf = (setup: ReturnType<typeof createSetupStore>) => setup.getState().page;

  it("goes from the start through the steps to step 5, and back one page at each step", () => {
    const setup = createSetupStore(fakeAuth());

    for (const page of ["step-1", "step-2", "step-3", "step-4", "box"]) {
      setup.next();
      expect(pageOf(setup)).toBe(page);
    }
    for (const page of ["step-4", "step-3", "step-2", "step-1", "start"]) {
      setup.back();
      expect(pageOf(setup)).toBe(page);
    }
  });

  it("'I have a Client ID' opens step 5, whose Back returns to the start", () => {
    const setup = createSetupStore(fakeAuth());
    setup.openStart();

    setup.haveId();
    expect(pageOf(setup)).toBe("box");
    setup.back();

    expect(pageOf(setup)).toBe("start");
  });

  it("keeps the step 5 it came from while a connection from it fails", async () => {
    const auth = fakeAuth();
    const setup = createSetupStore(auth);
    for (let at = 0; at < 5; at += 1) setup.next();
    setup.type(ID);

    await connect(setup, auth, failed("NETWORK"));
    setup.back();

    expect(setup.getState()).toEqual({ ...emptySetup, page: "step-4" });
  });

  it("the box opened from Settings is left for the session's screen", () => {
    const setup = createSetupStore(fakeAuth());

    setup.openChange();
    expect(setup.getState()).toMatchObject({ page: "box", from: "settings", text: "" });
    setup.back();

    expect(setup.getState()).toEqual(emptySetup);
  });

  it("is emptied once connected, whatever page it is on", () => {
    const auth = fakeAuth();
    const setup = createSetupStore(auth);
    setup.next();

    auth.set({ kind: "connected", account: null });

    expect(setup.getState()).toEqual(emptySetup);
  });
});

describe("setupStore: Copy and Open", () => {
  /** A store on step 1 whose browser and clipboard answer when the test says. */
  function onStepOne() {
    const opening: { resolve: () => void; reject: (error: unknown) => void }[] = [];
    const copying: ((done: boolean) => void)[] = [];
    const copied: string[] = [];
    const setup = createSetupStore(fakeAuth(), {
      openDashboard: () => new Promise<void>((resolve, reject) => opening.push({ resolve, reject })),
      openTerms: () => Promise.resolve(),
      openPrivacy: () => Promise.resolve(),
      copy: (text) => {
        copied.push(text);
        return new Promise<boolean>((resolve) => copying.push(resolve));
      },
    });
    setup.next();
    return { setup, opening, copying, copied };
  }

  it("a browser that does not open is told on the page, and a page that opens clears it", async () => {
    const { setup, opening } = onStepOne();

    const first = setup.openPage();
    opening[0]!.reject(new Error("no"));
    await first;
    expect(setup.getState()).toMatchObject({ page: "step-1", noBrowser: true });

    const second = setup.openPage();
    opening[1]!.resolve();
    await second;
    expect(setup.getState()).toMatchObject({ noBrowser: false, copied: null });
  });

  it("an answer that arrives on another page changes nothing", async () => {
    const { setup, opening, copying } = onStepOne();

    const opened = setup.openPage();
    const written = setup.copy();
    setup.next();
    opening[0]!.reject(new Error("no"));
    copying[0]!(false);
    await Promise.all([opened, written]);

    expect(setup.getState()).toEqual({ ...emptySetup, page: "step-2" });
  });

  it("copies the address of the page as one line, within the press", () => {
    const { setup, copied } = onStepOne();
    setup.next();
    setup.next();

    void setup.copy();

    expect(copied).toEqual(["http://127.0.0.1:8898/callback"]);
  });
});

describe("setupStore: a connection", () => {
  it("Try again connects with one press, with the ID in force", async () => {
    const auth = fakeAuth();
    const setup = createSetupStore(auth);
    await connect(setup, auth, failed("LOGIN_TIMEOUT"));

    void setup.connect();

    expect(auth.sent).toEqual([undefined, undefined]);
  });

  it.each([
    "NETWORK",
    "BROWSER_UNAVAILABLE",
    "LOGIN_PORT_UNAVAILABLE",
    "LOGIN_DENIED",
    "LOGIN_REJECTED",
    "CREDENTIAL_STORE",
    "UNEXPECTED",
  ] as const)("after %s, Try again connects with one press", async (code) => {
    const auth = fakeAuth();
    const setup = createSetupStore(auth);
    await connect(setup, auth, failed(code));

    await connect(setup, auth, { kind: "connected" });

    expect(auth.sent).toEqual([undefined, undefined]);
    expect(setup.getState()).toEqual(emptySetup);
  });

  it("Cancel while checking a Try again returns to the failure it was pressed from", async () => {
    const auth = fakeAuth();
    const setup = createSetupStore(auth);
    await connect(setup, auth, failed("NETWORK"));

    await connect(setup, auth, cancelled("checking"));

    expect(setup.getState()).toEqual({ ...emptySetup, failure: "NETWORK" });
  });

  it("sends nothing for a second press", () => {
    const { auth, setup } = onTheBox();

    void setup.connect();
    void setup.connect();

    expect(auth.sent).toEqual([ID]);
  });

  it("is emptied when the session connects, by its answer or by itself", async () => {
    const answered = onTheBox();
    await connect(answered.setup, answered.auth, { kind: "connected" });
    expect(answered.setup.getState()).toEqual(emptySetup);

    const told = onTheBox();
    told.auth.set({ kind: "connected", account: null });
    expect(told.setup.getState()).toEqual(emptySetup);
  });

  it("Cancel while checking returns to the page with the box as it was", async () => {
    const { auth, setup } = onTheBox();

    await connect(setup, auth, cancelled("checking"));

    expect(setup.getState()).toMatchObject({ page: "box", text: ID, failure: null });
  });

  it("Cancel at a later moment leaves no page, no failure and no text", async () => {
    const { auth, setup } = onTheBox();

    await connect(setup, auth, cancelled("waiting"));

    expect(setup.getState()).toEqual(emptySetup);
  });

  it("ignores how an older press ended", async () => {
    const { auth, setup } = onTheBox();
    void setup.connect();
    auth.set({ kind: "logged_out" });
    void setup.connect();

    auth.answer(0, failed("NETWORK"));
    await Promise.resolve();

    expect(setup.getState()).toMatchObject({ page: "box", text: ID, failure: null });
  });

  it("tells an ID that worked and was refused on the screen of the set up, with no page open", async () => {
    const auth = fakeAuth();
    const setup = createSetupStore(auth);

    await connect(setup, auth, failed("CLIENT_ID_UNKNOWN", true));

    expect(setup.getState()).toEqual({ ...emptySetup, failure: "CLIENT_ID_UNKNOWN" });
  });

  it("shows the box's failure for an ID that was not entered and never worked, and remembers that", async () => {
    const auth = fakeAuth();
    const setup = createSetupStore(auth);

    await connect(setup, auth, failed("CLIENT_ID_UNKNOWN"));

    expect(setup.getState()).toEqual({ ...emptySetup, page: "box", failure: "CLIENT_ID_UNKNOWN", neverWorked: true });
    setup.back();
    expect(setup.getState()).toEqual({ ...emptySetup, neverWorked: true });
    // The session now says the ID is unknown, which is no proof that it ever worked.
    await connect(setup, auth, failed("CLIENT_ID_UNKNOWN", true));
    expect(setup.getState()).toMatchObject({ page: "box", failure: "CLIENT_ID_UNKNOWN" });
  });

  it("forgets that once connected", async () => {
    const auth = fakeAuth();
    const setup = createSetupStore(auth);
    await connect(setup, auth, failed("CLIENT_ID_UNKNOWN"));

    auth.set({ kind: "connected", account: null });

    expect(setup.getState()).toEqual(emptySetup);
  });

  it("leaves a missing Client ID and a login already under way to the session", async () => {
    const auth = fakeAuth();
    const setup = createSetupStore(auth);

    await connect(setup, auth, failed("MISSING_CLIENT_ID"));
    await connect(setup, auth, { kind: "none" });

    expect(setup.getState()).toEqual(emptySetup);
  });
});

describe("what the Client ID row of Settings does", () => {
  const KINDS = ["loading", "logged_out", "ended", "unknown_client_id", "missing_client_id", "error"] as const;

  it.each(KINDS)("%s with no record on: opens the box to change it", (kind) => {
    expect(clientIdRow(kind, false)).toBe("change");
  });

  it.each(KINDS)("%s with a record on: the record has to go back first", (kind) => {
    expect(clientIdRow(kind, true)).toBe("record");
  });

  it("connected says to log out first, with a record on or without", () => {
    expect([clientIdRow("connected", false), clientIdRow("connected", true)]).toEqual(["connected", "connected"]);
  });

  it("a connection under way is shown", () => {
    expect(clientIdRow("connecting", false)).toBe("connecting");
  });
});

describe("setupStore: the page before the guide", () => {
  /** A store for a copy with no Client ID, whose browser opens or not as `browser` says. */
  function onTheTerms() {
    const auth = fakeAuth();
    auth.set({ kind: "missing_client_id" });
    const asked: string[] = [];
    const browser = { opens: true, wait: Promise.resolve() };
    const open = (page: string) => async () => {
      asked.push(page);
      const { opens } = browser;
      await browser.wait;
      if (!opens) throw new Error("no browser");
    };
    const setup = createSetupStore(auth, {
      openDashboard: open("dashboard"),
      openTerms: open("terms"),
      openPrivacy: open("privacy"),
      copy: () => Promise.resolve(true),
    });
    return { auth, setup, asked, browser };
  }

  it("opens each page, and neither of them agrees", async () => {
    const { setup, asked } = onTheTerms();

    await setup.openTerms();
    await setup.openPrivacy();

    expect(asked).toEqual(["terms", "privacy"]);
    expect(setup.getState()).toEqual(emptySetup);
  });

  it("tells each time that the browser did not open, until one page does", async () => {
    const { setup, browser } = onTheTerms();
    browser.opens = false;

    await setup.openTerms();
    expect(setup.getState()).toMatchObject({ noBrowser: true, refusals: 1, agreed: false });
    await setup.openPrivacy();
    expect(setup.getState()).toMatchObject({ noBrowser: true, refusals: 2 });
    browser.opens = true;
    await setup.openPrivacy();

    expect(setup.getState()).toEqual(emptySetup);
  });

  it("a browser that fails after I agree changes nothing", async () => {
    const { setup, browser } = onTheTerms();
    let end: () => void = () => undefined;
    browser.opens = false;
    browser.wait = new Promise<void>((resolve) => (end = resolve));
    const opening = setup.openTerms();

    setup.agree();
    end();
    await opening;

    expect(setup.getState()).toEqual({ ...emptySetup, agreed: true });
  });

  it("remembers the agreement through the guide, a failure and a cancelled connection", async () => {
    const { auth, setup } = onTheTerms();
    setup.agree();

    setup.next();
    setup.back();
    setup.back();
    expect(setup.getState()).toEqual({ ...emptySetup, agreed: true });
    setup.haveId();
    await connect(setup, auth, failed("LOGIN_DENIED"));
    expect(setup.getState().agreed).toBe(true);
    setup.haveId();
    await connect(setup, auth, cancelled("waiting"));

    expect(setup.getState()).toEqual({ ...emptySetup, agreed: true });
  });

  it("Settings does not go around it: the box opens only once the listener agreed", () => {
    const { setup } = onTheTerms();

    setup.openChange();
    expect(setup.getState().page).toBeNull();
    setup.agree();
    setup.openChange();

    expect(setup.getState()).toMatchObject({ page: "box", from: "settings" });
  });
});
