import { emit } from "@tauri-apps/api/event";
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";

import { App } from "./App";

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

/** A backend whose Spotify session is `logged_out` or `logged_in`; it records every command. */
function backend(session: "logged_out" | "logged_in") {
  const commands: string[] = [];
  mockIPC(
    (command) => {
      if (command.startsWith("plugin:event|")) return undefined;
      commands.push(command);
      switch (command) {
        case "auth_status":
          return { revision: 1, state: session };
        case "shelf_list":
        case "shelf_sync":
          return session === "logged_in" ? { state: "ready", albums: [], stale: false, problem: null } : { state: "logged_out" };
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

afterEach(() => {
  cleanup();
  clearMocks();
});

describe("App and the volume", () => {
  it("logged out makes no volume_get call and the fader says why it is off", async () => {
    const commands = backend("logged_out");
    render(<App />);

    await screen.findByText(/connect to spotify first/i);
    await waitFor(() => expect(commands).toContain("auth_status"));
    await screen.findByRole("button", { name: "Connect to Spotify" });

    expect(commands).not.toContain("volume_get");
    expect(screen.getByRole("slider", { name: "Volume" })).toHaveAttribute(
      "aria-valuetext",
      "Log in to control the volume",
    );
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("logged in, the volume is read", async () => {
    const commands = backend("logged_in");
    render(<App />);

    await waitFor(() => expect(commands).toContain("volume_get"));
    await waitFor(() =>
      expect(screen.getByRole("slider", { name: "Volume" })).toHaveAttribute("aria-valuenow", "40"),
    );
  });

  it.each([
    ["the login ends", { state: "logged_out", ended: true }],
    ["Spotify no longer knows the Client ID", { state: "client_id_unknown" }],
  ])("the fader follows when %s", async (_name, lost) => {
    backend("logged_in");
    render(<App />);
    const slider = () => screen.getByRole("slider", { name: "Volume" });
    await waitFor(() => expect(slider()).toHaveAttribute("aria-valuenow", "40"));

    await act(async () => {
      await emit("auth://changed", { revision: 2, login: null, ...lost });
      await new Promise<void>((done) => setTimeout(done, 0));
    });

    expect(slider()).toHaveAttribute("aria-valuetext", "Log in to control the volume");
  });
});
