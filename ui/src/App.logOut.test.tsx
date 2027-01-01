import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { emit } from "@tauri-apps/api/event";
import { clearMocks, mockIPC, mockWindows } from "@tauri-apps/api/mocks";

import { App } from "./App";

const heard = [{ title: "Heard song", artists: ["Somebody"], played_at_ms: 1_000 }];
const out = { revision: 2, login: null, state: "logged_out", ended: false };

/** A connected backend. `deletion` answers the deletion; what was deleted is gone from what it answers later. */
function backend(deletion: () => Promise<unknown> = () => Promise.resolve(out)) {
  const commands: string[] = [];
  let state: unknown = { revision: 1, login: null, state: "logged_in", account: "Fixture Listener" };
  let plays: unknown[] = heard;
  mockWindows("main");
  mockIPC(
    async (command) => {
      commands.push(command);
      switch (command) {
        case "auth_status":
          return state;
        case "auth_logout":
          return (state = out);
        case "auth_delete_everything":
          await deletion();
          plays = [];
          return (state = out);
        case "auth_login":
          state = { revision: 3, login: null, state: "logged_in", account: "Fixture Listener" };
          return { outcome: "connected", auth: state };
        case "shelf_list":
        case "shelf_sync":
          return { state: "ready", albums: [], stale: false, problem: null };
        case "history_recent":
          return plays;
        case "history_albums":
          return [];
        case "window_sizes":
          return { multiples: [3, 2] };
        default:
          return null;
      }
    },
    { shouldMockEvents: true },
  );
  return commands;
}

const press = (name: string) => userEvent.click(screen.getByRole("button", { name }));
const heading = (name: string) => screen.queryByRole("heading", { name });

/** Opens the page from Settings. */
async function openPage() {
  render(<App />);
  await screen.findByRole("button", { name: "History" });
  await press("Settings");
  await press("Log out");
}

afterEach(() => {
  cleanup();
  clearMocks();
});

describe("logging out", () => {
  it("opens the page in the place of Settings and logs nobody out by itself", async () => {
    const commands = backend();
    await openPage();

    expect(heading("Log out")).toHaveFocus();
    expect(heading("Settings")).toBeNull();
    expect(document.querySelector("main")).toHaveAttribute("inert");
    expect(commands).not.toContain("auth_logout");
  });

  it("Keep my shelf logs out and deletes nothing", async () => {
    const commands = backend();
    await openPage();

    await press("Keep my shelf");

    await waitFor(() => expect(commands).toContain("auth_logout"));
    expect(commands).not.toContain("auth_delete_everything");
    expect(heading("Log out")).toBeNull();
    expect(document.querySelector("main")).not.toHaveAttribute("inert");
  });

  it("Delete everything asks first, and Cancel goes back to the choice", async () => {
    const commands = backend();
    await openPage();

    await press("Delete everything");
    expect(heading("Delete everything?")).toHaveFocus();
    expect(commands).not.toContain("auth_delete_everything");
    await press("Cancel");

    expect(heading("Log out")).toHaveFocus();
    expect(commands).not.toContain("auth_delete_everything");
  });

  it("the yes deletes once, closes everything and forgets the history that was read", async () => {
    const commands = backend();
    await openPage();
    expect(screen.getByText(/Heard song/)).toBeInTheDocument();
    await press("Delete everything");

    await press("Yes, delete");

    await waitFor(() => expect(heading("Delete everything?")).toBeNull());
    expect(heading("Settings")).toBeNull();
    expect(commands.filter((command) => command === "auth_delete_everything")).toHaveLength(1);
    expect(commands).not.toContain("auth_logout");
    await waitFor(() => expect(screen.queryByText(/Heard song/)).toBeNull());
    expect(screen.getByRole("heading", { name: "Connect to Spotify" })).toBeVisible();
  });

  it("a failure keeps the listener connected, says so, and can be tried again", async () => {
    let fails = true;
    const refusal = { code: "STORAGE", message: "Not everything was deleted. Try again.", retryable: true };
    const commands = backend(() => (fails ? Promise.reject(refusal) : Promise.resolve()));
    await openPage();
    await press("Delete everything");

    await press("Yes, delete");
    expect(await screen.findByText("Not everything was deleted. Try again.")).toBeVisible();
    expect(screen.queryByRole("heading", { name: "Still logged in" })).toBeNull();
    fails = false;
    await press("Try again");

    await waitFor(() => expect(heading("Delete everything?")).toBeNull());
    expect(commands.filter((command) => command === "auth_delete_everything")).toHaveLength(2);
  });

  it("nothing closes the page while it deletes", async () => {
    let finish = () => {};
    backend(() => new Promise<void>((done) => (finish = done)));
    await openPage();
    await press("Delete everything");
    await press("Yes, delete");

    await userEvent.keyboard("{Escape}");
    await press("Settings");
    await press("Close log out");
    expect(heading("Delete everything?")).not.toBeNull();
    await act(async () => finish());

    await waitFor(() => expect(heading("Delete everything?")).toBeNull());
  });

  it.each([
    ["Escape", () => userEvent.keyboard("{Escape}")],
    ["Close", () => press("Close log out")],
  ])("%s goes back to Settings, with focus on Log out", async (_, close) => {
    const commands = backend();
    await openPage();
    await press("Delete everything");

    await close();

    const settings = screen.getByRole("region", { name: "Settings" });
    expect(within(settings).getByRole("button", { name: "Log out" })).toHaveFocus();
    expect(commands).not.toContain("auth_logout");
    expect(commands).not.toContain("auth_delete_everything");
  });

  it("a double click on Delete everything only asks", async () => {
    const commands = backend();
    await openPage();

    await userEvent.dblClick(screen.getByRole("button", { name: "Delete everything" }));

    expect(heading("Delete everything?")).not.toBeNull();
    expect(commands).not.toContain("auth_delete_everything");
  });

  it("a double click on Cancel does not log out", async () => {
    const commands = backend();
    await openPage();
    await press("Delete everything");

    await userEvent.dblClick(screen.getByRole("button", { name: "Cancel" }));

    expect(heading("Log out")).not.toBeNull();
    expect(commands).not.toContain("auth_logout");
  });

  it("a failure is told, and can be tried again, also when Spotify ends the login meanwhile", async () => {
    let fail = () => {};
    const commands = backend(() => new Promise<void>((_, refuse) => (fail = () => refuse(new Error("held")))));
    await openPage();
    await press("Delete everything");
    await press("Yes, delete");

    await act(() => emit("auth://changed", { ...out, ended: true }));
    await act(async () => fail());

    expect(await screen.findByText("Not everything was deleted. Try again.")).toBeVisible();
    await press("Try again");
    expect(commands.filter((command) => command === "auth_delete_everything")).toHaveLength(2);
  });

  it("a failure reads the history again, because a part of it may be gone", async () => {
    const commands = backend(() => Promise.reject(new Error("held")));
    await openPage();
    const reads = () => commands.filter((command) => command === "history_recent").length;
    const before = reads();
    await press("Delete everything");
    await press("Yes, delete");

    await waitFor(() => expect(reads()).toBeGreaterThan(before));
  });

  it("a login that Spotify ends closes the page and deletes nothing", async () => {
    const commands = backend();
    await openPage();
    await press("Delete everything");

    await act(() => emit("auth://changed", { ...out, ended: true }));

    await waitFor(() => expect(heading("Delete everything?")).toBeNull());
    expect(heading("Settings")).not.toBeNull();
    expect(commands).not.toContain("auth_delete_everything");
  });
});
