import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";

import type { AuthSnapshot } from "../../ipc/bindings/AuthSnapshot";
import { IpcFailure } from "../../ipc/errors";
import { createAuthStore, type AuthStore } from "../auth/authStore";
import {
  createPreferencesStore,
  DEFAULT_PREFERENCES,
  type PreferencesApi,
  type PreferencesStore,
} from "../preferences/preferencesStore";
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
  };
}

/** An auth store that has answered `snapshot`; `logout` is counted and answers logged out. */
async function signedIn(snapshot: AuthSnapshot = { state: "logged_in", account: "Fixture Listener" }) {
  const logout = vi.fn(() => Promise.resolve<AuthSnapshot>({ state: "logged_out" }));
  const auth = createAuthStore({
    status: () => Promise.resolve(snapshot),
    login: () => Promise.resolve(snapshot),
    logout,
  });
  await auth.refresh();
  return { auth, logout };
}

/** The App owns the open state of the panel; this holds it the same way. */
function Harness(props: Omit<TopBarContainerProps, "settingsOpen" | "onSettingsOpenChange">) {
  const [open, setOpen] = useState(false);
  return <TopBarContainer {...props} settingsOpen={open} onSettingsOpenChange={setOpen} />;
}

function setup(store: PreferencesStore = backend().store, auth: AuthStore = createAuthStore(fakeAuthApi())) {
  const windowApi = fakeWindowApi();
  render(<Harness preferences={store} auth={auth} windowApi={windowApi} />);
  return { windowApi, store };
}

function fakeAuthApi() {
  const loggedOut = () => Promise.resolve<AuthSnapshot>({ state: "logged_out" });
  return { status: loggedOut, login: loggedOut, logout: loggedOut };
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
      minimize: vi.fn(() => Promise.reject(new Error("denied"))),
      close: vi.fn(() => Promise.resolve()),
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
    const { auth } = await signedIn({ state: "logged_in", account: null });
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

  it("Log out is visible on opening and logs out with one Enter, then the panel goes", async () => {
    const user = userEvent.setup();
    const { auth, logout } = await signedIn();
    setup(backend().store, auth);

    await user.click(settings());
    expect(screen.getByRole("button", { name: "Log out" })).toBeVisible();
    screen.getByRole("button", { name: "Log out" }).focus();
    await user.keyboard("{Enter}");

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
