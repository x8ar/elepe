import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { useState } from "react";

import type { AuthSnapshot } from "../../ipc/bindings/AuthSnapshot";
import type { LoginAnswer } from "../../ipc/bindings/LoginAnswer";
import { IpcFailure } from "../../ipc/errors";
import { updateApi } from "../../ipc/client";
import { createUpdateStore } from "../update/updateStore";
import { createAuthStore, type AuthStore } from "../auth/authStore";
import { createSetupStore } from "../auth/setupStore";
import {
  createPreferencesStore,
  DEFAULT_PREFERENCES,
  type PreferencesApi,
  type PreferencesStore,
} from "../preferences/preferencesStore";
import { TextMetricsContext, textMetricsValue, type TextMetricsValue } from "./TextMetricsContext";
import { TopBarContainer, type TopBarContainerProps } from "./TopBarContainer";

/** A backend that remembers what was set, so the store holds what it answers. */
function backend(overrides: Partial<PreferencesApi> = {}) {
  const sent: unknown[] = [];
  let stored = DEFAULT_PREFERENCES;
  const api: PreferencesApi = {
    get: () => Promise.resolve(stored),
    set: (next) => {
      sent.push(next);
      stored = next;
      return Promise.resolve(next);
    },
    ...overrides,
  };
  return { store: createPreferencesStore(api), sent };
}

function fakeWindowApi() {
  return {
    minimize: vi.fn(() => Promise.resolve()),
    close: vi.fn(() => Promise.resolve()),
    sizes: vi.fn(() => Promise.resolve({ multiples: [3, 2] })),
  };
}

/** An auth store that has answered `snapshot`; `logout` is counted and answers logged out. */
async function signedIn(snapshot: AuthSnapshot = { revision: 1, login: null, state: "logged_in", account: "Fixture Listener" }) {
  const logout = vi.fn(() => Promise.resolve<AuthSnapshot>({ revision: 1, login: null, state: "logged_out", ended: false }));
  const auth = createAuthStore({
    status: () => Promise.resolve(snapshot),
    login: () => Promise.resolve({ outcome: "connected", auth: snapshot }),
    cancel: () => Promise.resolve(),
    logout,
    deleteEverything: logout,
  });
  await auth.refresh();
  return { auth, logout };
}

const NO_PAGES: TopBarContainerProps["updatePages"] = [];

/** The App owns the open state of the panel; this holds it the same way. */
function Harness(
  props: Omit<
    TopBarContainerProps,
    | "settingsOpen"
    | "onSettingsOpenChange"
    | "setup"
    | "recordOn"
    | "onShowSession"
    | "updates"
    | "updatePages"
    | "onUpdatePagesChange"
  >,
) {
  const [open, setOpen] = useState(false);
  const [setUp] = useState(() => createSetupStore(props.auth));
  // It never listens, so it knows nothing: the pages about updates are tested in App.updates.test.tsx.
  const [updates] = useState(() => createUpdateStore(updateApi));
  return (
    <TopBarContainer
      {...props}
      setup={setUp}
      recordOn={false}
      onShowSession={() => undefined}
      updates={updates}
      updatePages={NO_PAGES}
      onUpdatePagesChange={() => undefined}
      settingsOpen={open}
      onSettingsOpenChange={setOpen}
    />
  );
}

// The panel has two polite statuses: the hidden one says the new window size, the shown one is the line that the Client ID
// row and the log key share.
const sizeStatus = () => screen.getAllByRole("status").find((line) => line.classList.contains("sr-only"))!;
const failureLine = () => screen.getAllByRole("status").find((line) => line.classList.contains("settings__line"))!;

function setup(store: PreferencesStore = backend().store, auth: AuthStore = createAuthStore(fakeAuthApi())) {
  const windowApi = fakeWindowApi();
  render(<Harness preferences={store} auth={auth} windowApi={windowApi} />);
  return { windowApi, store };
}

function fakeAuthApi() {
  const loggedOut = () => Promise.resolve<AuthSnapshot>({ revision: 1, login: null, state: "logged_out", ended: false });
  const login = () => Promise.resolve<LoginAnswer>({ outcome: "cancelled", at: "waiting" });
  return { status: loggedOut, login, cancel: () => Promise.resolve(), logout: loggedOut, deleteEverything: loggedOut };
}

const pin = () => screen.getByRole("button", { name: "Always on top" });
const settings = () => screen.getByRole("button", { name: "Settings" });

describe("TopBarContainer pin", () => {
  it("starts unpinned on the defaults", () => {
    setup();

    expect(pin()).toHaveAttribute("aria-pressed", "false");
  });

  it("starts pinned when the saved preferences are", async () => {
    const { store } = backend({
      get: () => Promise.resolve({ ...DEFAULT_PREFERENCES, alwaysOnTop: true }),
    });
    await store.load();

    setup(store);

    expect(pin()).toHaveAttribute("aria-pressed", "true");
  });

  it("saves the whole preferences with the pin flipped and shows what the backend answers", async () => {
    const user = userEvent.setup();
    const { store, sent } = backend();
    setup(store);

    await user.click(pin());

    await waitFor(() => expect(pin()).toHaveAttribute("aria-pressed", "true"));
    expect(sent).toEqual([{ ...DEFAULT_PREFERENCES, alwaysOnTop: true }]);

    await user.click(pin());

    await waitFor(() => expect(pin()).toHaveAttribute("aria-pressed", "false"));
    expect(sent).toEqual([
      { ...DEFAULT_PREFERENCES, alwaysOnTop: true },
      { ...DEFAULT_PREFERENCES, alwaysOnTop: false },
    ]);
  });

  it("stays unpinned when the window refuses, because the store asks the backend what it holds", async () => {
    const user = userEvent.setup();
    const refusal = new IpcFailure({ code: "UNEXPECTED", message: "No.", retryable: false });
    const { store } = backend({ set: () => Promise.reject(refusal) });
    setup(store);

    await user.click(pin());

    await waitFor(() => expect(pin()).toHaveAttribute("aria-pressed", "false"));
  });

  it("follows a change made elsewhere in the store", async () => {
    const { store } = backend();
    setup(store);

    await store.update({ alwaysOnTop: true });

    await waitFor(() => expect(pin()).toHaveAttribute("aria-pressed", "true"));
  });
});

describe("TopBarContainer window controls", () => {
  it("minimizes and closes through the window api", async () => {
    const user = userEvent.setup();
    const { windowApi } = setup();

    await user.click(screen.getByRole("button", { name: "Minimize" }));
    expect(windowApi.minimize).toHaveBeenCalledTimes(1);
    expect(windowApi.close).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Close" }));
    expect(windowApi.close).toHaveBeenCalledTimes(1);
  });

  it("does not crash on a window call that fails", async () => {
    const user = userEvent.setup();
    const windowApi = {
      ...fakeWindowApi(),
      minimize: vi.fn(() => Promise.reject(new Error("denied"))),
    };
    render(
      <Harness
        preferences={backend().store}
        auth={createAuthStore(fakeAuthApi())}
        windowApi={windowApi}
      />,
    );

    await user.click(screen.getByRole("button", { name: "Minimize" }));

    expect(windowApi.minimize).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "Minimize" })).toBeInTheDocument();
  });
});

describe("TopBarContainer settings panel size", () => {
  it("opens it at one size, 275 high, and a new render from above keeps it in place with focus on its key", async () => {
    const user = userEvent.setup();
    const props = { preferences: backend().store, auth: createAuthStore(fakeAuthApi()), windowApi: fakeWindowApi() };
    const view = render(<Harness {...props} />);
    await user.click(settings());
    const panel = screen.getByRole("region", { name: "Settings" });
    const key = screen.getByRole("switch", { name: "CRT effect" });
    key.focus();
    expect(panel.style.getPropertyValue("--h")).toBe("275");
    expect(panel.className.split(" ")).not.toContain("settings--over-shelf");

    view.rerender(<Harness {...props} />);

    expect(screen.getByRole("region", { name: "Settings" })).toBe(panel);
    expect(panel.style.getPropertyValue("--h")).toBe("275");
    expect(key).toHaveFocus();
  });
});

describe("TopBarContainer settings button", () => {
  it("starts collapsed, expands on activation and collapses on a second one", async () => {
    const user = userEvent.setup();
    setup();
    expect(settings()).toHaveAttribute("aria-expanded", "false");

    await user.click(settings());
    expect(settings()).toHaveAttribute("aria-expanded", "true");

    await user.click(settings());
    expect(settings()).toHaveAttribute("aria-expanded", "false");
  });

  it("opens from the keyboard", async () => {
    const user = userEvent.setup();
    setup();

    await user.tab();
    await user.keyboard("{Enter}");

    expect(settings()).toHaveAttribute("aria-expanded", "true");
  });

  it("closes on Escape and returns focus to the button, wherever focus had moved", async () => {
    const user = userEvent.setup();
    setup();
    await user.click(settings());
    pin().focus();

    await user.keyboard("{Escape}");

    expect(settings()).toHaveAttribute("aria-expanded", "false");
    expect(settings()).toHaveFocus();
  });

  it("opens a panel over the display with the toggles and closes it from the button", async () => {
    const user = userEvent.setup();
    setup();
    expect(screen.queryByRole("region", { name: "Settings" })).toBeNull();

    await user.click(settings());
    const panel = screen.getByRole("region", { name: "Settings" });

    expect(within(panel).getByRole("switch", { name: "Accessible font" })).toBeInTheDocument();
    expect(within(panel).getByRole("switch", { name: "CRT effect" })).toBeInTheDocument();
    expect(settings()).toHaveAttribute("aria-controls", panel.id);
    expect(screen.getByRole("heading", { name: "Settings" })).toHaveFocus();

    await user.click(settings());

    expect(screen.queryByRole("region", { name: "Settings" })).toBeNull();
    expect(settings()).not.toHaveAttribute("aria-controls");
  });

  it("Escape removes the panel and returns focus to the button", async () => {
    const user = userEvent.setup();
    setup();
    await user.click(settings());

    await user.keyboard("{Escape}");

    expect(screen.queryByRole("region", { name: "Settings" })).toBeNull();
    expect(settings()).toHaveFocus();
  });

  it("the Close key closes the panel and returns focus to the settings button, like Escape", async () => {
    const user = userEvent.setup();
    setup();
    await user.click(settings());

    await user.click(screen.getByRole("button", { name: "Close settings" }));

    expect(screen.queryByRole("region", { name: "Settings" })).toBeNull();
    expect(settings()).toHaveAttribute("aria-expanded", "false");
    expect(settings()).toHaveFocus();
  });

  it("leaves the window's own Close key alone: it is still the only button named Close", async () => {
    const user = userEvent.setup();
    const { windowApi } = setup();
    await user.click(settings());

    await user.click(screen.getByRole("button", { name: "Close" }));

    expect(windowApi.close).toHaveBeenCalledTimes(1);
  });

  it("leaves focus alone when Escape is pressed with the panel closed", async () => {
    const user = userEvent.setup();
    setup();
    pin().focus();

    await user.keyboard("{Escape}");

    expect(pin()).toHaveFocus();
    expect(settings()).toHaveAttribute("aria-expanded", "false");
  });
});

describe("TopBarContainer settings panel", () => {
  it("the toggles persist through the preferences store and show what it answers", async () => {
    const user = userEvent.setup();
    const { store, sent } = backend();
    setup(store);
    await user.click(settings());

    await user.click(screen.getByRole("switch", { name: "Accessible font" }));
    await waitFor(() =>
      expect(screen.getByRole("switch", { name: "Accessible font" })).toHaveAttribute("aria-checked", "true"),
    );
    await user.click(screen.getByRole("switch", { name: "CRT effect" }));
    await waitFor(() =>
      expect(screen.getByRole("switch", { name: "CRT effect" })).toHaveAttribute("aria-checked", "false"),
    );

    expect(sent).toEqual([
      { ...DEFAULT_PREFERENCES, accessibleFont: true },
      { ...DEFAULT_PREFERENCES, accessibleFont: true, crt: false },
    ]);
  });

  it("a toggle is operable from the keyboard alone", async () => {
    const user = userEvent.setup();
    const { store, sent } = backend();
    setup(store);

    await user.tab();
    await user.keyboard("{Enter}");
    // the panel took focus: Tab leaves the heading for the first toggle
    await user.tab();
    await user.keyboard(" ");

    await waitFor(() => expect(sent).toEqual([{ ...DEFAULT_PREFERENCES, accessibleFont: true }]));
  });

  it("shows the signed-in account name and Log out", async () => {
    const user = userEvent.setup();
    const { auth } = await signedIn();
    setup(backend().store, auth);

    await user.click(settings());

    expect(screen.getByRole("group", { name: "Fixture Listener" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Log out" })).toBeVisible();
  });

  it("shows Spotify account when the account is None", async () => {
    const user = userEvent.setup();
    const { auth } = await signedIn({ revision: 1, login: null, state: "logged_in", account: null });
    setup(backend().store, auth);

    await user.click(settings());

    expect(screen.getByRole("group", { name: "Spotify account" })).toBeInTheDocument();
  });

  it("holds no account line and no Log out unless a session is connected", async () => {
    const user = userEvent.setup();
    setup();

    await user.click(settings());

    expect(screen.queryByRole("button", { name: "Log out" })).toBeNull();
    expect(screen.queryByRole("group")).toBeNull();
  });

  it("Log out is visible on opening, and keeping the shelf logs out and takes the panel away", async () => {
    const user = userEvent.setup();
    const { auth, logout } = await signedIn();
    setup(backend().store, auth);

    await user.click(settings());
    expect(screen.getByRole("button", { name: "Log out" })).toBeVisible();
    screen.getByRole("button", { name: "Log out" }).focus();
    await user.keyboard("{Enter}");
    // Focus is on the heading of the page, so the same Enter again does nothing.
    await user.keyboard("{Enter}");
    expect(logout).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Keep my shelf" }));

    await waitFor(() => expect(auth.getState()).toEqual({ kind: "logged_out" }));
    expect(logout).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("region", { name: "Settings" })).toBeNull();
    expect(settings()).toHaveAttribute("aria-expanded", "false");
  });

  it("follows the session: a logout made elsewhere takes the account and Log out away", async () => {
    const user = userEvent.setup();
    const { auth } = await signedIn();
    setup(backend().store, auth);
    await user.click(settings());
    expect(screen.getByRole("button", { name: "Log out" })).toBeInTheDocument();

    await auth.logout();

    await waitFor(() => expect(screen.queryByRole("button", { name: "Log out" })).toBeNull());
    expect(screen.getByRole("region", { name: "Settings" })).toBeInTheDocument();
  });
});

describe("TopBarContainer window size", () => {
  const sizeKey = (name = /^Window size \dx$/) => screen.getByRole("button", { name });

  /** The container under a metrics provider, so a test can change the art scale the window has. */
  function setupSize({
    multiples = [3, 2],
    scale = 3,
    store = backend().store,
    sizes = vi.fn(() => Promise.resolve({ multiples })),
  }: {
    multiples?: number[];
    scale?: number;
    store?: PreferencesStore;
    sizes?: () => Promise<{ multiples: number[] }>;
  } = {}) {
    const windowApi = { ...fakeWindowApi(), sizes: vi.fn(sizes) };
    const tree = (value: TextMetricsValue) => (
      <TextMetricsContext.Provider value={value}>
        <Harness preferences={store} auth={createAuthStore(fakeAuthApi())} windowApi={windowApi} />
      </TextMetricsContext.Provider>
    );
    const view = render(tree(textMetricsValue(scale, "pixel")));
    return {
      windowApi,
      store,
      setScale: (next: number) => view.rerender(tree(textMetricsValue(next, "pixel"))),
    };
  }

  it("the Window size key shows the multiple the window has, not the stored choice", async () => {
    const user = userEvent.setup();
    const { store } = backend({ get: () => Promise.resolve({ ...DEFAULT_PREFERENCES, windowScale: 2 }) });
    await store.load();
    setupSize({ scale: 3, store });

    await user.click(settings());

    expect(sizeKey()).toHaveTextContent("Window size 3x");
  });

  it("opening the panel asks for the multiples once, and a closed panel asks nothing", async () => {
    const user = userEvent.setup();
    const { windowApi } = setupSize();
    expect(windowApi.sizes).not.toHaveBeenCalled();

    await user.click(settings());

    await waitFor(() => expect(sizeKey()).not.toHaveAttribute("aria-disabled", "true"));
    expect(windowApi.sizes).toHaveBeenCalledTimes(1);
  });

  it("pressing the key sends the next multiple through the preferences: with [3, 2] at 3x it sends 2", async () => {
    const user = userEvent.setup();
    const { store, sent } = backend();
    setupSize({ scale: 3, store });
    await user.click(settings());
    await waitFor(() => expect(sizeKey()).not.toHaveAttribute("aria-disabled", "true"));

    await user.click(sizeKey());

    await waitFor(() => expect(sent).toEqual([{ ...DEFAULT_PREFERENCES, windowScale: 2 }]));
  });

  it("at 2x with [3, 2] it sends null, the automatic size", async () => {
    const user = userEvent.setup();
    const { store, sent } = backend();
    setupSize({ scale: 2, store });
    await user.click(settings());
    await waitFor(() => expect(sizeKey()).not.toHaveAttribute("aria-disabled", "true"));

    await user.click(sizeKey());

    await waitFor(() => expect(sent).toEqual([{ ...DEFAULT_PREFERENCES, windowScale: null }]));
  });

  it("the multiples are asked again after a press and when the art scale changes", async () => {
    const user = userEvent.setup();
    const { windowApi, setScale } = setupSize();
    await user.click(settings());
    await waitFor(() => expect(windowApi.sizes).toHaveBeenCalledTimes(1));

    await user.click(sizeKey());
    await waitFor(() => expect(windowApi.sizes).toHaveBeenCalledTimes(2));

    setScale(2);
    await waitFor(() => expect(windowApi.sizes).toHaveBeenCalledTimes(3));
  });

  it("a failed sizes call leaves the key aria-disabled and breaks nothing", async () => {
    const user = userEvent.setup();
    const { store, sent } = backend();
    const { windowApi } = setupSize({ store, sizes: () => Promise.reject(new Error("no")) });

    await user.click(settings());
    await waitFor(() => expect(windowApi.sizes).toHaveBeenCalledTimes(1));
    await user.click(sizeKey());

    expect(sizeKey()).toHaveAttribute("aria-disabled", "true");
    expect(sent).toEqual([]);
    expect(screen.getByRole("region", { name: "Settings" })).toBeInTheDocument();
  });

  it("the key is aria-disabled when only one size is on offer, or the window is at a size that is not", async () => {
    const user = userEvent.setup();
    const { setScale } = setupSize({ multiples: [2], scale: 2 });
    await user.click(settings());
    await waitFor(() => expect(sizeKey()).toHaveTextContent("Window size 2x"));
    expect(sizeKey()).toHaveAttribute("aria-disabled", "true");

    setScale(1);
    expect(sizeKey()).toHaveAttribute("aria-disabled", "true");
  });

  it("an answer that is not a list offers nothing and breaks nothing", async () => {
    const user = userEvent.setup();
    const { windowApi } = setupSize({
      sizes: () => Promise.resolve({} as { multiples: number[] }),
    });

    await user.click(settings());
    await waitFor(() => expect(windowApi.sizes).toHaveBeenCalledTimes(1));

    expect(sizeKey()).toHaveAttribute("aria-disabled", "true");
  });

  it("a refused set leaves the store on what the backend holds", async () => {
    const user = userEvent.setup();
    const refusal = new IpcFailure({ code: "UNEXPECTED", message: "No.", retryable: false });
    const { store } = backend({ set: () => Promise.reject(refusal) });
    setupSize({ store });
    await user.click(settings());
    await waitFor(() => expect(sizeKey()).not.toHaveAttribute("aria-disabled", "true"));

    await user.click(sizeKey());

    await waitFor(() => expect(store.getState().windowScale).toBeNull());
    expect(sizeKey()).toHaveTextContent("Window size 3x");
  });

  it("focus stays on the Window size key while the size changes, and the new size is announced", async () => {
    const user = userEvent.setup();
    const { setScale } = setupSize();
    await user.click(settings());
    await waitFor(() => expect(sizeKey()).not.toHaveAttribute("aria-disabled", "true"));
    sizeKey().focus();
    expect(sizeStatus()).toBeEmptyDOMElement();

    setScale(2);

    expect(sizeKey(/^Window size 2x$/)).toHaveFocus();
    expect(sizeStatus()).toHaveTextContent("Window size 2x");
  });
});

describe("TopBarContainer log folder", () => {
  afterEach(() => clearMocks());

  const logKey = () => screen.getByRole("button", { name: "Open log folder" });
  const panel = () => screen.queryByRole("region", { name: "Settings" });
  const refusal = () => new IpcFailure({ code: "UNEXPECTED", message: "Log folder did not open.", retryable: true });

  /** A log folder whose every press stays unanswered until the test answers it. */
  function fakeLogApi() {
    const answers: { opened: () => Promise<void>; refused: () => Promise<void> }[] = [];
    const openFolder = vi.fn(
      () =>
        new Promise<void>((resolve, reject) => {
          answers.push({
            opened: () => act(async () => resolve()),
            refused: () => act(async () => reject(refusal())),
          });
        }),
    );
    return { openFolder, answers };
  }

  async function opened(auth: AuthStore = createAuthStore(fakeAuthApi())) {
    const user = userEvent.setup();
    const logApi = fakeLogApi();
    render(<Harness preferences={backend().store} auth={auth} windowApi={fakeWindowApi()} logApi={logApi} />);
    await user.click(settings());
    return { user, logApi };
  }

  it("a click, Enter and Space each ask once, and the panel stays open with focus on the key", async () => {
    const { user, logApi } = await opened();

    await user.click(logKey());
    expect(logApi.openFolder).toHaveBeenCalledTimes(1);
    await user.keyboard("{Enter}");
    expect(logApi.openFolder).toHaveBeenCalledTimes(2);
    await user.keyboard(" ");
    expect(logApi.openFolder).toHaveBeenCalledTimes(3);

    expect(panel()).toBeInTheDocument();
    expect(logKey()).toHaveFocus();
  });

  it("asks the backend for the folder and for nothing that plays", async () => {
    const sent: string[] = [];
    mockIPC((command) => {
      sent.push(command);
      return null;
    });
    const user = userEvent.setup();
    setup();
    await user.click(settings());

    await user.click(logKey());

    expect(sent).toEqual(["log_folder_open"]);
    expect(failureLine()).toBeEmptyDOMElement();
  });

  it("says nothing when the folder opens", async () => {
    const { user, logApi } = await opened();

    await user.click(logKey());
    await logApi.answers[0]!.opened();

    expect(failureLine()).toBeEmptyDOMElement();
  });

  it.each([
    ["signed in", async () => (await signedIn()).auth],
    ["signed out", async () => createAuthStore(fakeAuthApi())],
  ])("%s, shows the failure line when the folder does not open, and keeps focus", async (_name, auth) => {
    const { user, logApi } = await opened(await auth());

    await user.click(logKey());
    await logApi.answers[0]!.refused();

    expect(failureLine()).toHaveTextContent(/^Log folder did not open$/);
    expect(logKey()).toHaveFocus();
    expect(panel()).toBeInTheDocument();
  });

  it("clears the line at the next press, and shows it again if that one fails too", async () => {
    const { user, logApi } = await opened();
    await user.click(logKey());
    await logApi.answers[0]!.refused();

    await user.click(logKey());
    expect(failureLine()).toBeEmptyDOMElement();
    await logApi.answers[1]!.refused();

    expect(failureLine()).toHaveTextContent("Log folder did not open");
  });

  it("shares its line with the Client ID row: each takes what the other said", async () => {
    const { user, logApi } = await opened((await signedIn()).auth);
    const clientId = () => screen.getByRole("button", { name: "Spotify Client ID" });
    await user.click(logKey());
    await logApi.answers[0]!.refused();

    await user.click(clientId());
    expect(failureLine()).toHaveTextContent("Log out to change your Client ID.");
    await user.click(logKey());
    expect(failureLine()).toBeEmptyDOMElement();
    await user.click(clientId());
    await logApi.answers[1]!.refused();
    expect(failureLine()).toHaveTextContent("Log out to change your Client ID.");
  });

  it("an earlier press that fails late says nothing over a later one", async () => {
    const { user, logApi } = await opened();
    await user.click(logKey());
    await user.click(logKey());

    await logApi.answers[1]!.opened();
    await logApi.answers[0]!.refused();

    expect(failureLine()).toBeEmptyDOMElement();
  });

  it.each([
    ["the Close key", (user: UserEvent) => user.click(screen.getByRole("button", { name: "Close settings" }))],
    ["Escape", (user: UserEvent) => user.keyboard("{Escape}")],
    ["the settings button", (user: UserEvent) => user.click(settings())],
  ])("closing by %s clears the line", async (_name, close) => {
    const { user, logApi } = await opened();
    await user.click(logKey());
    await logApi.answers[0]!.refused();

    await close(user);
    expect(panel()).toBeNull();
    await user.click(settings());

    expect(failureLine()).toBeEmptyDOMElement();
  });

  it("a failure that arrives after the panel closed is not shown when it opens again", async () => {
    const { user, logApi } = await opened();
    await user.click(logKey());
    await user.keyboard("{Escape}");

    await logApi.answers[0]!.refused();
    await user.click(settings());

    expect(failureLine()).toBeEmptyDOMElement();
  });
});
