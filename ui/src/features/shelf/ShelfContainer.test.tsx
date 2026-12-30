import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import type { AlbumSidesView } from "../../ipc/bindings/AlbumSidesView";
import type { IpcError } from "../../ipc/bindings/IpcError";
import type { ShelfSnapshot } from "../../ipc/bindings/ShelfSnapshot";
import { ShelfContainer } from "./ShelfContainer";

const albums = [
  { id: "a1", title: "Alpha", artists: ["Artist"], total_tracks: 2, image_url: null },
  { id: "b2", title: "Bravo", artists: ["Artist"], total_tracks: 1, image_url: null },
];

const cached: ShelfSnapshot = { state: "ready", albums: [albums[0]!], stale: true, problem: null };
const fresh: ShelfSnapshot = { state: "ready", albums, stale: false, problem: null };
const loggedOut: ShelfSnapshot = { state: "logged_out" };

const sides: AlbumSidesView = {
  album_id: "a1",
  title: "Alpha",
  artists: ["Artist"],
  image_url: null,
  sides: [
    {
      label: "A",
      disc: 1,
      blank: false,
      duration_ms: 300_000,
      tracks: [{ title: "Opening", duration_ms: 300_000 }],
    },
  ],
};

type Handler = (command: string, payload: Record<string, unknown>) => unknown;

/** Installs an IPC mock with events and records every command the UI sends. */
function backend(handler: Handler) {
  const commands: string[] = [];
  mockIPC(
    (command, payload) => {
      if (command.startsWith("plugin:event|")) return undefined;
      commands.push(command);
      return handler(command, (payload ?? {}) as Record<string, unknown>);
    },
    { shouldMockEvents: true },
  );
  return commands;
}

const rejected = (error: IpcError) => Promise.reject(error);

afterEach(() => {
  // Unmount first: leaving the page unlistens, which needs the event mock.
  cleanup();
  clearMocks();
});

describe("ShelfContainer", () => {
  it("asks the backend for the open album's page on Spotify", async () => {
    const asked: unknown[] = [];
    backend((command, payload) => {
      if (command === "spotify_album_open") return void asked.push(payload);
      return command === "album_sides" ? sides : fresh;
    });
    render(<ShelfContainer />);

    await userEvent.click(await screen.findByRole("button", { name: /open the sleeve of alpha/i }));
    await userEvent.click(await screen.findByRole("button", { name: "Open Spotify" }));

    expect(asked).toEqual([{ albumId: "a1" }]);
  });

  it("shows the cached shelf, then the refreshed one", async () => {
    const commands = backend((command) => (command === "shelf_list" ? cached : fresh));

    render(<ShelfContainer />);

    expect(await screen.findByRole("group", { name: /album 1 of 2/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /alpha/i })).toBeInTheDocument();
    expect(screen.queryByText(/not been refreshed/i)).not.toBeInTheDocument();
    expect(commands).toEqual(["shelf_list", "shelf_sync"]);
  });

  it("puts the cached sleeves on screen while the refresh is still running", async () => {
    backend((command) =>
      command === "shelf_list" ? cached : new Promise<ShelfSnapshot>(() => undefined),
    );

    render(<ShelfContainer />);

    expect(await screen.findByRole("button", { name: /alpha/i })).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent(/refreshing your shelf/i);
  });

  it("asks for a login when there is no session, and does not refresh", async () => {
    const commands = backend(() => loggedOut);

    render(<ShelfContainer />);

    expect(await screen.findByText(/log in to spotify to see your shelf/i)).toBeInTheDocument();
    expect(commands).toEqual(["shelf_list"]);
  });

  it("keeps the cached shelf when the refresh fails and tries again on request", async () => {
    const user = userEvent.setup();
    let syncs = 0;
    const commands = backend((command) => {
      if (command === "shelf_list") return cached;
      syncs += 1;
      return syncs === 1
        ? rejected({ code: "NETWORK", message: "Spotify could not be reached.", retryable: true })
        : fresh;
    });

    render(<ShelfContainer />);

    expect(await screen.findByRole("alert")).toHaveTextContent("Spotify could not be reached.");
    expect(screen.getByRole("button", { name: /alpha/i })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /try again/i }));
    expect(await screen.findByRole("group", { name: /album 1 of 2/i })).toBeInTheDocument();
    expect(commands).toEqual(["shelf_list", "shelf_sync", "shelf_sync"]);
  });

  it("follows the session it is told: a login loads the shelf, a logout hides it", async () => {
    let session: ShelfSnapshot = loggedOut;
    const commands = backend((command) => (command === "shelf_list" ? session : fresh));
    const { rerender } = render(<ShelfContainer connected={false} />);
    await screen.findByText(/log in to spotify/i);

    session = cached;
    rerender(<ShelfContainer connected />);
    expect(await screen.findByRole("group", { name: /album 1 of 2/i })).toBeInTheDocument();
    // The same session told again, as with its account name, loads nothing.
    rerender(<ShelfContainer connected />);
    rerender(<ShelfContainer connected={false} />);

    expect(await screen.findByText(/log in to spotify to see your shelf/i)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /alpha/i })).not.toBeInTheDocument();
    expect(commands).toEqual(["shelf_list", "shelf_list", "shelf_sync"]);
  });

  it("does not load again when the session is first found to be connected", async () => {
    const commands = backend((command) => (command === "shelf_list" ? cached : fresh));
    const { rerender } = render(<ShelfContainer />);
    await screen.findByRole("group", { name: /album 1 of 2/i });

    rerender(<ShelfContainer connected />);

    expect(commands).toEqual(["shelf_list", "shelf_sync"]);
  });

  it("opens a sleeve and shows its sides", async () => {
    const user = userEvent.setup();
    const seen: Record<string, unknown>[] = [];
    backend((command, payload) => {
      if (command === "album_sides") {
        seen.push(payload);
        return sides;
      }
      return command === "shelf_list" ? cached : fresh;
    });
    render(<ShelfContainer />);

    await user.click(await screen.findByRole("button", { name: /alpha/i }));

    expect(await screen.findByRole("heading", { name: /side a/i })).toBeInTheDocument();
    expect(screen.getByText("Opening")).toBeInTheDocument();
    await waitFor(() => expect(seen).toEqual([{ albumId: "a1" }]));
  });

  it("puts the open sleeve on the turntable when asked", async () => {
    const user = userEvent.setup();
    const onPutOnTurntable = vi.fn();
    backend((command) => {
      if (command === "album_sides") return sides;
      return command === "shelf_list" ? cached : fresh;
    });
    render(<ShelfContainer onPutOnTurntable={onPutOnTurntable} />);

    await user.click(await screen.findByRole("button", { name: /alpha/i }));
    await user.click(await screen.findByRole("button", { name: "Put it on the turntable" }));

    expect(onPutOnTurntable).toHaveBeenCalledWith("a1");
  });
});
