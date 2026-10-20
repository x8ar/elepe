import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { App } from "./App";
import { sides, snapshot } from "./features/turntable/testFixtures";

const idle = snapshot({
  phase: "idle",
  album_id: null,
  side: null,
  track: null,
  track_ms: null,
  side_ms: null,
});
const cued = snapshot({ phase: "cued", track: null, track_ms: null, side_ms: null });

function backend(turntable: ReturnType<typeof snapshot>) {
  mockIPC(
    (command) => {
      if (command.startsWith("plugin:event|")) return undefined;
      switch (command) {
        case "auth_status":
          return { state: "logged_in" };
        case "shelf_list":
        case "shelf_sync":
          return {
            state: "ready",
            stale: false,
            albums: [{ id: "a1", title: "Alpha", artists: ["Artist"], total_tracks: 3, image_url: null }],
          };
        case "album_sides":
          return sides;
        case "history_recent":
          return [];
        case "history_albums":
          return [];
        case "turntable_state":
          return turntable;
        case "volume_get":
          return { state: "level", percent: 50 };
        default:
          throw new Error(`unexpected command ${command}`);
      }
    },
    { shouldMockEvents: true },
  );
}

afterEach(() => {
  cleanup();
  clearMocks();
});

describe("App History key", () => {
  it("shows the shelf first, with a History key and no history", async () => {
    backend(idle);
    render(<App />);

    expect(await screen.findByRole("heading", { name: /your shelf/i })).toBeVisible();
    expect(screen.getByRole("button", { name: "History" })).toBeVisible();
    expect(screen.getByRole("heading", { name: "Listening history", hidden: true })).not.toBeVisible();
  });

  it("swaps the shelf for the history in the same area, and back", async () => {
    const user = userEvent.setup();
    backend(idle);
    render(<App />);
    await screen.findByRole("heading", { name: /your shelf/i });

    await user.click(screen.getByRole("button", { name: "History" }));

    expect(screen.getByRole("heading", { name: "Listening history" })).toBeVisible();
    expect(screen.getByRole("heading", { name: /your shelf/i, hidden: true })).not.toBeVisible();
    expect(screen.queryByRole("button", { name: "History" })).toBeNull();

    await user.click(screen.getByRole("button", { name: "Back to the shelf" }));

    expect(screen.getByRole("heading", { name: /your shelf/i })).toBeVisible();
    expect(screen.getByRole("heading", { name: "Listening history", hidden: true })).not.toBeVisible();
  });

  it("keeps keyboard focus on the key that replaces the one pressed", async () => {
    const user = userEvent.setup();
    backend(idle);
    render(<App />);
    await screen.findByRole("heading", { name: /your shelf/i });

    screen.getByRole("button", { name: "History" }).focus();
    await user.keyboard("{Enter}");
    expect(screen.getByRole("button", { name: "Back to the shelf" })).toHaveFocus();

    await user.keyboard("{Enter}");
    expect(screen.getByRole("button", { name: "History" })).toHaveFocus();
  });

  it("is not offered while a record is on the platter", async () => {
    backend(cued);
    render(<App />);

    await screen.findByRole("heading", { name: /side a on the platter/i });
    expect(screen.queryByRole("button", { name: "History" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Back to the shelf" })).toBeNull();
  });
});
