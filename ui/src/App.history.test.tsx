import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { cleanup, render, screen, within } from "@testing-library/react";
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

function backend(turntable: ReturnType<typeof snapshot>, plays: unknown[] = []) {
  mockIPC(
    (command) => {
      if (command.startsWith("plugin:event|")) return undefined;
      switch (command) {
        case "auth_status":
          return { state: "logged_in", account: null };
        case "shelf_list":
        case "shelf_sync":
          return {
            state: "ready",
            stale: false,
            problem: null,
            albums: [{ id: "a1", title: "Alpha", artists: ["Artist"], total_tracks: 3, image_url: null }],
          };
        case "album_sides":
          return sides;
        case "history_recent":
          return plays;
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

const originalWidth = window.innerWidth;
afterEach(() => {
  cleanup();
  clearMocks();
  window.innerWidth = originalWidth;
});

/** `count` plays, newest first, one minute apart. */
const trackPlays = (count: number) =>
  Array.from({ length: count }, (_, n) => ({
    title: `Track ${String(n).padStart(2, "0")}`,
    artists: ["Artist"],
    played_at: new Date(Date.UTC(2026, 9, 8, 15, 59 - n)).toISOString(),
  }));

describe("App History key", () => {
  it("shows the shelf first, with a History key and no history", async () => {
    backend(idle);
    render(<App />);

    expect(await screen.findByRole("heading", { name: /your shelf/i })).toBeVisible();
    expect(screen.getByRole("button", { name: "History" })).toBeVisible();
    expect(screen.getByRole("heading", { name: "Listening history", hidden: true })).not.toBeVisible();
  });

  it("sits in the crate's first key row, after the flip keys", async () => {
    backend(idle);
    render(<App />);
    const history = await screen.findByRole("button", { name: "History" });

    expect(history.parentElement).toBe(screen.getByRole("button", { name: "Next album" }).parentElement);
    expect(
      screen.getByRole("button", { name: "Next album" }).compareDocumentPosition(history) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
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

  it("is not offered while a record is on the platter: on the first tick of the load the shelf is still dissolving, and its key is out of reach in the inert panel stage", async () => {
    backend(cued);
    render(<App />);

    await screen.findByRole("heading", { name: /side a on the platter/i });
    expect(screen.getByRole("button", { name: "History" }).closest("[inert]")).not.toBeNull();
    expect(screen.queryByRole("button", { name: "Back to the shelf" })).toBeNull();
  });
});

describe("App history paging", () => {
  it("gives the history the text metrics of the window scale: seven entries on the first page at 2x", async () => {
    const user = userEvent.setup();
    window.innerWidth = 400;
    backend(idle, trackPlays(30));
    render(<App />);
    await screen.findByRole("heading", { name: /your shelf/i });

    await user.click(screen.getByRole("button", { name: "History" }));

    // capacity 167 (R3-7): the two headings and the empty albums note leave room for seven plays
    expect(await screen.findByText(/^Page 1 of 4$/)).toBeVisible();
    expect(within(screen.getByRole("list", { name: "Recently played" })).getAllByRole("listitem")).toHaveLength(7);
  });

  it("and thirteen on the first page at 3x", async () => {
    const user = userEvent.setup();
    window.innerWidth = 600;
    backend(idle, trackPlays(30));
    render(<App />);
    await screen.findByRole("heading", { name: /your shelf/i });

    await user.click(screen.getByRole("button", { name: "History" }));

    // capacity 182
    expect(await screen.findByText(/^Page 1 of 3$/)).toBeVisible();
    expect(within(screen.getByRole("list", { name: "Recently played" })).getAllByRole("listitem")).toHaveLength(13);
  });

  it("keeps the page when the history is swapped for the shelf and back", async () => {
    const user = userEvent.setup();
    window.innerWidth = 600;
    backend(idle, trackPlays(30));
    render(<App />);
    await screen.findByRole("heading", { name: /your shelf/i });
    await user.click(screen.getByRole("button", { name: "History" }));
    await user.click(await screen.findByRole("button", { name: "Next page" }));
    expect(screen.getByText("Page 2 of 3")).toBeVisible();

    await user.click(screen.getByRole("button", { name: "Back to the shelf" }));
    await user.click(screen.getByRole("button", { name: "History" }));

    expect(screen.getByText("Page 2 of 3")).toBeVisible();
  });
});
