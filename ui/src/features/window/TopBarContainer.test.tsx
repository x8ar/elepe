import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { IpcFailure } from "../../ipc/errors";
import {
  createPreferencesStore,
  DEFAULT_PREFERENCES,
  type PreferencesApi,
  type PreferencesStore,
} from "../preferences/preferencesStore";
import { TopBarContainer } from "./TopBarContainer";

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

function setup(store: PreferencesStore = backend().store) {
  const windowApi = fakeWindowApi();
  render(<TopBarContainer preferences={store} windowApi={windowApi} />);
  return { windowApi, store };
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
    render(<TopBarContainer preferences={backend().store} windowApi={windowApi} />);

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

  it("leaves focus alone when Escape is pressed with the panel closed", async () => {
    const user = userEvent.setup();
    setup();
    pin().focus();

    await user.keyboard("{Escape}");

    expect(pin()).toHaveFocus();
    expect(settings()).toHaveAttribute("aria-expanded", "false");
  });
});
