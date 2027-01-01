import { emit } from "@tauri-apps/api/event";
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { App } from "./App";
import { reduceMotion, restoreMotion, sides, snapshot } from "./features/turntable/testFixtures";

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
    await user.click(screen.getByRole("button", { name: "Keep my shelf" }));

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
    await user.click(screen.getByRole("button", { name: "Keep my shelf" }));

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

describe("App and the Spotify Client ID row", () => {
  const ID = "0123456789abcdef0123456789abcdef";
  const needleUp = snapshot({ phase: "needle_up", track: 1, track_ms: 20_000, side_ms: 320_000 });

  /** A backend that answers `session`, whose login stays waiting for the browser. */
  function session(answer: object, turntable: object = idle) {
    const commands: string[] = [];
    mockIPC(
      (command) => {
        if (command.startsWith("plugin:event|")) return undefined;
        commands.push(command);
        switch (command) {
          case "auth_status":
            return { revision: 1, login: null, ...answer };
          case "auth_login":
            return new Promise(() => undefined);
          case "shelf_list":
          case "shelf_sync":
            return { state: "ready", albums: [], stale: false, problem: null };
          case "history_recent":
          case "history_albums":
            return [];
          case "album_sides":
            return sides;
          case "volume_get":
            return { state: "no_device" };
          default:
            return turntable;
        }
      },
      { shouldMockEvents: true },
    );
    return commands;
  }

  const row = () => screen.getByRole("button", { name: "Spotify Client ID" });
  const panel = () => screen.queryByRole("region", { name: "Settings" });
  const box = () => screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Client ID" });
  const change = () => screen.getByRole("heading", { name: "Change your Client ID" });
  /** What could change the login, the saved ID, the browser or the playback. */
  const acts = (commands: string[]) =>
    commands.filter((command) => /^(auth_(login|logout)|spotify_|turntable_(?!state))/.test(command));
  async function openSettings(user: ReturnType<typeof userEvent.setup>) {
    await user.click(settingsButton());
  }
  const tell = (answer: object) =>
    act(async () => {
      await emit("auth://changed", { revision: 2, login: null, ...answer });
      await new Promise<void>((done) => setTimeout(done, 0));
    });

  it("with no Client ID, leads to what the listener has to agree to first, and not to the box", async () => {
    const user = userEvent.setup();
    session({ state: "missing_client_id" });
    render(<App />);
    await screen.findByRole("heading", { name: "Before you start" });
    await openSettings(user);

    await user.click(row());

    expect(panel()).toBeNull();
    expect(screen.getByRole("heading", { name: "Before you start" })).toBeInTheDocument();
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(document.activeElement).not.toBe(document.body);
  });

  it.each([
    ["never connected", { state: "logged_out", ended: false }, "Connect to Spotify"],
    ["an ended login", { state: "logged_out", ended: true }, "Connect again"],
    ["an unknown Client ID", { state: "client_id_unknown" }, "Set up again"],
    ["no Client ID", { state: "missing_client_id" }, "Welcome to Elepé"],
  ] as const)(
    "%s: closes Settings, opens the empty box with focus on its heading, and Back changes nothing",
    async (_name, answer, heading) => {
      const user = userEvent.setup();
      const commands = session(answer);
      render(<App />);
      if (answer.state === "missing_client_id") {
        await user.click(await screen.findByRole("button", { name: "I agree" }));
      }
      await screen.findByRole("heading", { name: heading });
      await openSettings(user);

      row().focus();
      await user.keyboard("{Enter}");

      expect(panel()).toBeNull();
      expect(change()).toHaveFocus();
      expect(box().value).toBe("");
      expect(screen.getByText("Paste the new one here. Your shelf stays.")).toBeInTheDocument();
      await user.click(screen.getByRole("button", { name: "Back" }));
      expect(screen.getByRole("heading", { name: heading })).toBeInTheDocument();
      expect(screen.queryByRole("textbox")).toBeNull();
      expect(acts(commands)).toEqual([]);
    },
  );

  it("asked again over the box it opened: the box is emptied and its heading takes focus", async () => {
    const user = userEvent.setup();
    session({ state: "logged_out", ended: false });
    const { container } = render(<App />);
    await screen.findByRole("heading", { name: "Connect to Spotify" });
    await openSettings(user);
    await user.click(row());
    await user.click(box());
    await user.paste(ID);

    await openSettings(user);
    expect(panel()?.textContent).not.toContain(ID);
    await user.click(row());

    expect(box().value).toBe("");
    expect(change()).toHaveFocus();
    expect(container.ownerDocument.body.innerHTML).not.toContain(ID);
  });

  it("connected: says to log out first, keeps the panel and changes nothing; the line goes with the panel", async () => {
    const user = userEvent.setup();
    const commands = session({ state: "logged_in", account: null });
    render(<App />);
    await screen.findByRole("heading", { name: /your shelf/i });
    await openSettings(user);

    await user.click(row());

    expect(screen.getByText("Log out to change your Client ID.")).toHaveAttribute("role", "status");
    expect(row()).toHaveFocus();
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(acts(commands)).toEqual([]);
    await user.keyboard("{Escape}");
    await openSettings(user);
    expect(screen.queryByText("Log out to change your Client ID.")).toBeNull();
  });

  it("a line that no longer applies goes: the login ends under it", async () => {
    const user = userEvent.setup();
    session({ state: "logged_in", account: null });
    render(<App />);
    await screen.findByRole("heading", { name: /your shelf/i });
    await openSettings(user);
    await user.click(row());

    await tell({ state: "logged_out", ended: true });

    expect(screen.queryByText("Log out to change your Client ID.")).toBeNull();
    expect(panel()).not.toBeNull();
  });

  it("a record on and not connected: says to put the record back first, and plays nothing", async () => {
    const user = userEvent.setup();
    const commands = session({ state: "logged_out", ended: true }, needleUp);
    render(<App />);
    await screen.findByRole("button", { name: /^put back/i });
    await openSettings(user);
    const before = commands.length;

    await user.click(row());

    expect(screen.getByText("Put the record back to change your Client ID.")).toHaveAttribute("role", "status");
    expect(panel()).not.toBeNull();
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(commands.slice(before)).toEqual([]);
  });

  it("a connection under way: closes Settings and shows it, still waiting, with focus on its heading", async () => {
    const user = userEvent.setup();
    const commands = session({ state: "logged_out", ended: false });
    render(<App />);
    await user.click(await screen.findByRole("button", { name: "Connect to Spotify" }));
    await tell({ state: "logged_out", ended: false, login: "waiting" });
    await openSettings(user);
    const before = commands.length;

    await user.click(row());

    expect(panel()).toBeNull();
    expect(screen.getByRole("heading", { name: "Waiting for you" })).toHaveFocus();
    expect(screen.getByRole("button", { name: "Cancel" })).toBeInTheDocument();
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(commands.slice(before)).toEqual([]);
  });
});
