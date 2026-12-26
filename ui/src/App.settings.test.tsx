import { emit } from "@tauri-apps/api/event";
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { App } from "./App";
import { reduceMotion, restoreMotion } from "./features/turntable/testFixtures";

const idle = {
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

/** A backend whose session is signed in as `account`, or logged out once Log out is pressed. */
function backend(account: string | null) {
  const commands: string[] = [];
  let loggedIn = true;
  mockIPC(
    (command) => {
      if (command.startsWith("plugin:event|")) return undefined;
      commands.push(command);
      switch (command) {
        case "auth_status":
          return loggedIn ? { revision: 1, state: "logged_in", account } : { revision: 1, state: "logged_out" };
        case "auth_logout":
          loggedIn = false;
          return { state: "logged_out" };
        case "shelf_list":
        case "shelf_sync":
          return loggedIn ? { state: "ready", albums: [], stale: false, problem: null } : { state: "logged_out" };
        case "history_recent":
        case "history_albums":
          return [];
        case "volume_get":
          return { state: "level", percent: 40 };
        default:
          return idle;
      }
    },
    { shouldMockEvents: true },
  );
  return commands;
}

beforeEach(() => reduceMotion());

afterEach(() => {
  cleanup();
  clearMocks();
  restoreMotion();
});

const settingsButton = () => screen.getByRole("button", { name: "Settings" });

/** What a browser puts in the tab order (a slider is a div with a role and a tabindex). */
const FOCUSABLE = 'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])';

describe("App and the settings panel", () => {
  it("shows the account name and Log out in the panel and nowhere else", async () => {
    const user = userEvent.setup();
    backend("Fixture Listener");
    const { container } = render(<App />);
    await screen.findByRole("heading", { name: /your shelf/i });

    expect(screen.queryByRole("button", { name: "Log out" })).toBeNull();
    expect(screen.queryAllByRole("group", { name: "Fixture Listener" })).toHaveLength(0);
    expect(container.textContent).not.toContain("Fixture Listener");

    await user.click(settingsButton());
    const panel = screen.getByRole("region", { name: "Settings" });

    expect(within(panel).getAllByRole("group", { name: "Fixture Listener" })).toHaveLength(1);
    expect(screen.getAllByRole("button", { name: "Log out" })).toHaveLength(1);
    expect(within(panel).getByRole("button", { name: "Log out" })).toBeVisible();
    expect(screen.queryByRole("heading", { name: /connected to spotify/i })).toBeNull();

    await user.keyboard("{Escape}");

    expect(screen.queryByRole("button", { name: "Log out" })).toBeNull();
    expect(container.textContent).not.toContain("Fixture Listener");
  });

  it("while settings is open the device content is inert and Tab stays in the panel", async () => {
    const user = userEvent.setup();
    backend("Fixture Listener");
    const { container } = render(<App />);
    await screen.findByRole("heading", { name: /your shelf/i });
    const device = container.querySelector("main.device");
    expect(device).not.toBeNull();
    expect(device).not.toHaveAttribute("inert");
    expect(device?.querySelectorAll(FOCUSABLE).length).toBeGreaterThan(0);

    await user.click(settingsButton());

    expect(device).toHaveAttribute("inert");
    const panel = screen.getByRole("region", { name: "Settings" });
    const topBar = container.querySelector("header.top-bar");
    const reachable = [...container.querySelectorAll(FOCUSABLE)].filter((el) => !el.closest("[inert]"));
    expect(reachable.length).toBeGreaterThan(0);
    for (const element of reachable) {
      expect(panel.contains(element) || topBar?.contains(element), element.outerHTML).toBe(true);
    }
    // the panel keeps what it needs reachable: its toggles, Log out and Close
    expect(reachable.filter((el) => panel.contains(el)).length).toBeGreaterThanOrEqual(4);
  });

  it("closing the panel removes inert, by Escape, by the button and by Close", async () => {
    const user = userEvent.setup();
    backend("Fixture Listener");
    const { container } = render(<App />);
    await screen.findByRole("heading", { name: /your shelf/i });
    const device = container.querySelector("main.device");

    for (const close of [
      () => user.keyboard("{Escape}"),
      () => user.click(settingsButton()),
      () => user.click(screen.getByRole("button", { name: "Close settings" })),
    ]) {
      await user.click(settingsButton());
      expect(device).toHaveAttribute("inert");

      await close();

      expect(screen.queryByRole("region", { name: "Settings" })).toBeNull();
      expect(device).not.toHaveAttribute("inert");
    }
  });

  it("the Close key closes the panel and returns focus to the settings button", async () => {
    const user = userEvent.setup();
    backend("Fixture Listener");
    render(<App />);
    await screen.findByRole("heading", { name: /your shelf/i });
    await user.click(settingsButton());

    screen.getByRole("button", { name: "Close settings" }).focus();
    await user.keyboard("{Enter}");

    expect(screen.queryByRole("region", { name: "Settings" })).toBeNull();
    expect(settingsButton()).toHaveFocus();
    expect(settingsButton()).toHaveAttribute("aria-expanded", "false");
  });

  it("Log out also lifts inert, so the gate that appears can take focus", async () => {
    const user = userEvent.setup();
    backend("Fixture Listener");
    const { container } = render(<App />);
    await screen.findByRole("heading", { name: /your shelf/i });
    await user.click(settingsButton());

    await user.click(screen.getByRole("button", { name: "Log out" }));

    const gate = await screen.findByRole("heading", { name: /connect to spotify/i });
    expect(container.querySelector("main.device")).not.toHaveAttribute("inert");
    await waitFor(() => expect(gate).toHaveFocus());
  });

  it("shows Spotify account when Spotify gave no name", async () => {
    const user = userEvent.setup();
    backend(null);
    render(<App />);
    await screen.findByRole("heading", { name: /your shelf/i });

    await user.click(settingsButton());

    expect(screen.getByRole("group", { name: "Spotify account" })).toBeInTheDocument();
  });

  it("logging out in the panel shows the gate in the shelf panel, from one shared auth store", async () => {
    const user = userEvent.setup();
    const commands = backend("Fixture Listener");
    render(<App />);
    await screen.findByRole("heading", { name: /your shelf/i });
    await user.click(settingsButton());

    await user.click(screen.getByRole("button", { name: "Log out" }));

    const gate = await screen.findByRole("heading", { name: /connect to spotify/i });
    expect(gate).toBeVisible();
    expect(gate.closest(".panel")).not.toBeNull();
    expect(screen.queryByRole("region", { name: "Settings" })).toBeNull();
    // one store: the status was asked once, at start, and the logout was sent once
    expect(commands.filter((command) => command === "auth_status")).toHaveLength(1);
    expect(commands.filter((command) => command === "auth_logout")).toHaveLength(1);
    await waitFor(() => expect(gate).toHaveFocus());
  });
});

describe("App and a rejection that arrives while the settings panel is open", () => {
  it("takes the account and Log out away, puts focus on the panel heading and swaps the shelf for Connect again", async () => {
    const user = userEvent.setup();
    backend("Fixture Listener");
    render(<App />);
    await screen.findByRole("heading", { name: /your shelf/i });
    await user.click(settingsButton());
    const panel = screen.getByRole("region", { name: "Settings" });
    within(panel).getByRole("button", { name: "Log out" }).focus();

    await act(async () => {
      await emit("auth://changed", { revision: 2, login: null, state: "logged_out", ended: true });
      await new Promise<void>((done) => setTimeout(done, 0));
    });

    expect(within(panel).queryByRole("button", { name: "Log out" })).toBeNull();
    expect(within(panel).queryByRole("group", { name: "Fixture Listener" })).toBeNull();
    expect(within(panel).getByRole("heading", { name: "Settings" })).toHaveFocus();
    expect(screen.getByRole("heading", { name: "Connect again" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: /your shelf/i, hidden: true })).not.toBeVisible();
    expect(screen.getByRole("slider", { name: "Volume" })).toHaveAttribute(
      "aria-valuetext",
      "Log in to control the volume",
    );
  });
});
