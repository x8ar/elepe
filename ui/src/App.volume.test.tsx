import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { cleanup, render, screen, waitFor } from "@testing-library/react";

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
  volume: { state: "no_device" },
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
          return { state: session };
        case "shelf_list":
        case "shelf_sync":
          return session === "logged_in" ? { state: "ready", albums: [], stale: false } : { state: "logged_out" };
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

    await screen.findByText(/nothing is playing/i);
    await waitFor(() => expect(commands).toContain("auth_status"));
    await screen.findByRole("button", { name: "Connect to Spotify" });

    expect(commands).not.toContain("volume_get");
    expect(screen.getByRole("slider", { name: "Volume" })).toHaveAttribute(
      "aria-valuetext",
      "Connect to Spotify to control the volume",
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
});
