import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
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
  volume: { state: "no_device" },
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
          return loggedIn ? { state: "logged_in", account } : { state: "logged_out" };
        case "auth_logout":
          loggedIn = false;
          return { state: "logged_out" };
        case "shelf_list":
        case "shelf_sync":
          return loggedIn ? { state: "ready", albums: [], stale: false } : { state: "logged_out" };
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
