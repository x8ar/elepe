import { emit } from "@tauri-apps/api/event";
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { App } from "./App";
import { reduceMotion, restoreMotion } from "./features/turntable/testFixtures";
import type { UpdateSnapshot } from "./ipc/bindings/UpdateSnapshot";

const IDLE: UpdateSnapshot = {
  phase: "idle",
  installed: "1.1.0",
  offered: null,
  received: null,
  total: null,
  problem: null,
  news: false,
};
const OFFER: UpdateSnapshot = { ...IDLE, phase: "offered", offered: "1.2.0" };

const turntable = {
  phase: "idle",
  album_id: null,
  side: null,
  track: null,
  track_ms: null,
  side_ms: null,
  fault: null,
  has_next_side: false,
  polling_suspended: false,
  volume: null,
};

/** A connected backend whose updates stand at `start`; every change is also sent as an event, as the real one does. */
async function open(start: UpdateSnapshot, browserFails = false) {
  const calls: [string, unknown][] = [];
  let updates = start;
  const change = (next: UpdateSnapshot) => {
    updates = next;
    void emit("update://state", next);
    return next;
  };
  mockIPC(
    (command, args) => {
      if (command === "release_notes_open") {
        calls.push([command, args]);
        if (browserFails) throw { code: "BROWSER_UNAVAILABLE", message: "x", retryable: true };
        return null;
      }
      if (command.startsWith("plugin:event|")) return undefined;
      if (command.startsWith("update_") && command !== "update_state") calls.push([command, args]);
      switch (command) {
        case "auth_status":
          return { revision: 1, state: "logged_in", account: "Fixture Listener" };
        case "shelf_list":
        case "shelf_sync":
          return { state: "ready", albums: [], stale: false, problem: null };
        case "history_recent":
        case "history_albums":
          return [];
        case "volume_get":
          return { state: "level", percent: 40 };
        case "update_state":
          return updates;
        case "update_check":
          return change({ ...IDLE, phase: "upToDate" });
        case "update_start":
          change({ ...updates, phase: "downloading" });
          return "started";
        case "update_not_now":
        case "update_skip":
          return change(IDLE);
        case "update_news_seen":
          return change({ ...updates, news: false });
        default:
          return turntable;
      }
    },
    { shouldMockEvents: true },
  );
  const view = render(<App />);
  await screen.findByRole("heading", { name: /your shelf/i });
  const tell = (next: UpdateSnapshot) => act(async () => void change(next));
  return { ...view, calls, tell, user: userEvent.setup() };
}

beforeEach(() => reduceMotion());
afterEach(() => {
  vi.useRealTimers();
  cleanup();
  clearMocks();
  restoreMotion();
});

const key = (name = "Update") => screen.findByRole("button", { name });
const noKey = (name: string) => expect(screen.queryByRole("button", { name })).toBeNull();
const gear = () => screen.getByRole("button", { name: "Settings" });
const page = (name: string) => screen.getByRole("region", { name });
const noPage = () => expect(document.querySelector(".update")).toBeNull();
const word = () => document.querySelector(".top-bar__word");

describe("the key of the top bar", () => {
  it("is not there while there is nothing to say", async () => {
    await open(IDLE);

    noKey("Update");
    noKey("What's new");
    expect(word()).toBeNull();
  });

  it("stands left of the gear with an offer, and nothing opens by itself", async () => {
    const { container } = await open(OFFER);

    const update = await key();

    expect(update.nextElementSibling).toBe(gear());
    expect(update).toHaveClass("top-bar__button--update");
    noPage();
    expect(container.querySelector("main.device")).not.toHaveAttribute("inert");
  });

  it("stays while the version is looked for again, downloaded and installed", async () => {
    const { tell } = await open(OFFER);
    await key();

    for (const phase of ["looking", "downloading", "installing"] as const) {
      await tell({ ...OFFER, phase });
      expect(screen.getByRole("button", { name: "Update" })).toBeVisible();
    }
  });

  it("offers the news after an update, and an offer goes before them", async () => {
    const { tell } = await open({ ...IDLE, news: true });
    expect(await key("What's new")).toHaveClass("top-bar__button--news");

    await tell({ ...OFFER, news: true });

    expect(await key()).toBeVisible();
    noKey("What's new");
  });

  it("offers no news in a version that ships none", async () => {
    await open({ ...IDLE, installed: "9.9.9", news: true });

    noKey("What's new");
  });
});

describe("the word beside the key", () => {
  it("shows for 8 seconds the first time only, and is told to a screen reader", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { tell } = await open(OFFER);
    await key();
    expect(word()).toHaveAttribute("data-word", "update");
    expect(word()).toHaveAttribute("aria-hidden", "true");
    expect(screen.getByText("New version ready")).toHaveAttribute("role", "status");

    await act(() => vi.advanceTimersByTimeAsync(7_000));
    expect(word()).not.toBeNull();
    await act(() => vi.advanceTimersByTimeAsync(1_100));
    expect(word()).toBeNull();
    expect(await key()).toBeVisible();

    await tell(IDLE);
    await tell(OFFER);
    expect(await key()).toBeVisible();
    expect(word()).toBeNull();
  });

  it("goes when the page is opened, also from the word itself", async () => {
    const { user } = await open(OFFER);
    await key();

    await user.click(word()!);

    expect(page("New version ready")).toBeVisible();
    expect(word()).toBeNull();
  });
});

describe("the notice", () => {
  it("makes the device inert, and Close, Escape and the key put it away with focus on the key", async () => {
    const { user, container, calls } = await open(OFFER);
    const update = await key();

    for (const close of [
      () => user.click(screen.getByRole("button", { name: "Close updates" })),
      () => user.keyboard("{Escape}"),
      () => user.click(update),
    ]) {
      await user.click(update);
      expect(page("New version ready")).toBeVisible();
      expect(update).toHaveAttribute("aria-expanded", "true");
      expect(container.querySelector("main.device")).toHaveAttribute("inert");
      await close();
      noPage();
      expect(container.querySelector("main.device")).not.toHaveAttribute("inert");
      expect(update).toHaveFocus();
    }
    expect(calls).toEqual([]);
  });

  it("starts the update of that version and shows how it goes", async () => {
    const { user, calls, tell } = await open(OFFER);
    await user.click(await key());

    await user.click(screen.getByRole("button", { name: "Update now" }));

    expect(calls).toEqual([["update_start", { version: "1.2.0" }]]);
    await waitFor(() => expect(page("Getting it ready")).toBeVisible());
    await tell({ ...OFFER, phase: "installing" });
    expect(page("Updating")).toBeVisible();
    // Nothing puts it away: Elepé is about to close.
    for (const press of [
      () => user.keyboard("{Escape}"),
      () => user.click(gear()),
      () => user.click(screen.getByRole("button", { name: "Update" })),
    ]) {
      await press();
      expect(page("Updating")).toBeVisible();
    }
  });

  it.each([
    ["Not now", "update_not_now"],
    ["Skip this version", "update_skip"],
  ])("%s closes it, takes the key away and leaves focus on the gear", async (name, command) => {
    const { user, calls } = await open(OFFER);
    await user.click(await key());

    await user.click(screen.getByRole("button", { name }));

    noPage();
    await waitFor(() => noKey("Update"));
    expect(calls).toEqual([[command, { version: "1.2.0" }]]);
    expect(gear()).toHaveFocus();
  });
});

describe("the news", () => {
  it("count as seen once opened, and the page stays until it is closed", async () => {
    const { user, calls } = await open({ ...IDLE, news: true });

    await user.click(await key("What's new"));

    expect(calls).toEqual([["update_news_seen", {}]]);
    await waitFor(() => noKey("What's new"));
    expect(page("What's new")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Close news" }));
    noPage();
    expect(gear()).toHaveFocus();
  });

  it("open the full notes in the browser, and the page stays", async () => {
    const { user, calls } = await open({ ...IDLE, news: true });
    await user.click(await key("What's new"));

    await user.click(screen.getByRole("button", { name: "Full notes on GitHub" }));

    expect(calls.at(-1)).toEqual(["release_notes_open", {}]);
    expect(page("What's new")).toBeVisible();
    expect(screen.queryByText("Your browser did not open. Try again.")).toBeNull();
  });

  it("say when the browser did not open, until the page closes", async () => {
    const { user } = await open(IDLE, true);
    await user.click(gear());
    await user.click(screen.getByRole("button", { name: /^Updates/ }));
    await user.click(screen.getByRole("button", { name: "What's new" }));

    await user.click(screen.getByRole("button", { name: "Full notes on GitHub" }));
    expect((await screen.findByText("Your browser did not open. Try again.")).parentElement).toHaveClass("update__alert");

    await user.keyboard("{Escape}");
    await user.click(screen.getByRole("button", { name: "What's new" }));
    expect(screen.queryByText("Your browser did not open. Try again.")).toBeNull();
  });
});

describe("the Updates row in Settings", () => {
  const row = () => within(page("Settings")).getByRole("button", { name: /^Updates/ });

  it("names the installed version and opens the Updates page, which goes back to the row", async () => {
    const { user, container, calls } = await open(IDLE);
    await user.click(gear());
    expect(row()).toHaveAccessibleName("Updates 1.1.0");
    expect(row()).not.toHaveClass("settings__toggle--new");

    await user.click(row());
    expect(page("Updates")).toBeVisible();
    expect(screen.queryByRole("region", { name: "Settings" })).toBeNull();
    expect(container.querySelector("main.device")).toHaveAttribute("inert");
    await user.click(screen.getByRole("button", { name: "Look now" }));
    expect(calls).toEqual([["update_check", {}]]);
    expect(await screen.findByText("You have the newest version.")).toBeVisible();

    await user.keyboard("{Escape}");
    noPage();
    expect(row()).toHaveFocus();
  });

  it("goes to the news and back a page at a time", async () => {
    const { user } = await open(IDLE);
    await user.click(gear());
    await user.click(row());
    await user.click(screen.getByRole("button", { name: "What's new" }));
    expect(screen.getByRole("heading", { name: "What's new" })).toHaveFocus();

    await user.keyboard("{Escape}");
    expect(page("Updates")).toBeVisible();
    await user.keyboard("{Escape}");
    expect(page("Settings")).toBeVisible();
    await user.keyboard("{Escape}");
    expect(gear()).toHaveFocus();
  });

  it("is light with an offer, says which, and opens the notice", async () => {
    const { user } = await open(OFFER);
    await key();
    await user.click(gear());
    expect(row()).toHaveAccessibleName("Updates New: 1.2.0");
    expect(row()).toHaveClass("settings__toggle--new");

    await user.click(row());
    expect(page("New version ready")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Not now" }));

    await waitFor(() => expect(row()).toHaveAccessibleName("Updates 1.1.0"));
    expect(row()).toHaveFocus();
  });

  it("the gear opens Settings on its heading, also after a page was left for another", async () => {
    const { user } = await open(IDLE);
    await user.click(gear());
    await user.click(row());
    await user.click(screen.getByRole("button", { name: "What's new" }));
    await user.keyboard("{Escape}");

    await user.click(gear());

    expect(screen.getByRole("heading", { name: "Settings" })).toHaveFocus();
  });

  it("the gear leaves a page for Settings, and the key leaves Settings for the notice", async () => {
    const { user } = await open(OFFER);
    await user.click(await key());

    await user.click(gear());
    noPage();
    expect(page("Settings")).toBeVisible();
    await user.click(await key());

    expect(page("New version ready")).toBeVisible();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("region", { name: "Settings" })).toBeNull();
  });
});
