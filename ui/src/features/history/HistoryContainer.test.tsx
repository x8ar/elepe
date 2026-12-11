import { emit } from "@tauri-apps/api/event";
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import type { HeardAlbumView } from "../../ipc/bindings/HeardAlbumView";
import type { IpcError } from "../../ipc/bindings/IpcError";
import type { PlayedTrack } from "../../ipc/bindings/PlayedTrack";
import { snapshot } from "../turntable/testFixtures";
import { HistoryContainer } from "./HistoryContainer";

const heard = (id: string, title: string): HeardAlbumView => ({
  album_id: id,
  title,
  artists: ["Artist"],
  completed_at: "2026-10-08T12:00:00.000Z",
});

const played = (title: string): PlayedTrack => ({
  title,
  artists: ["Artist"],
  played_at: "2026-10-08T12:00:00.000Z",
});

const idle = snapshot({ phase: "idle", album_id: null, side: null, track: null });
const playing = snapshot({ phase: "playing" });
const runout = snapshot({ phase: "runout" });
const cued = snapshot({ phase: "cued" });

type Handler = (command: string, payload: Record<string, unknown>) => unknown;

/** Installs an IPC mock with events and records every command the UI sends. */
function backend(handler: Handler) {
  const commands: string[] = [];
  const payloads: Record<string, unknown>[] = [];
  mockIPC(
    (command, payload) => {
      if (command.startsWith("plugin:event|")) return undefined;
      commands.push(command);
      payloads.push((payload ?? {}) as Record<string, unknown>);
      return handler(command, (payload ?? {}) as Record<string, unknown>);
    },
    { shouldMockEvents: true },
  );
  return { commands, payloads };
}

/** A backend whose history can change between reads. */
function library() {
  const log = { plays: [played("Opening")], albums: [heard("a1", "Alpha")] };
  const calls = backend((command) => (command === "history_recent" ? log.plays : log.albums));
  return { log, ...calls };
}

const rejected = (error: IpcError) => Promise.reject(error);

const reads = (commands: string[]) => commands.filter((c) => c === "history_albums").length;

afterEach(() => {
  // Unmount first: leaving the page unlistens, which needs the event mock.
  cleanup();
  clearMocks();
});

describe("HistoryContainer", () => {
  it("reads the history on mount and shows both lists", async () => {
    const { commands, payloads } = library();

    render(<HistoryContainer />);

    const albums = await screen.findByRole("list", { name: "Heard in full" });
    expect(within(albums).getByText(/^Alpha/)).toBeInTheDocument();
    const plays = screen.getByRole("list", { name: "Recently played" });
    expect(within(plays).getByText(/^Opening/)).toBeInTheDocument();
    expect([...commands].sort()).toEqual(["history_albums", "history_recent"]);
    expect(payloads[commands.indexOf("history_recent")]).toEqual({ limit: 50 });
  });

  it("says the history is loading until the backend answers", async () => {
    backend(() => new Promise(() => undefined));

    render(<HistoryContainer />);

    expect(await screen.findByRole("status")).toHaveTextContent(/loading your history/i);
  });

  it("explains an empty history", async () => {
    backend(() => []);

    render(<HistoryContainer />);

    expect(await screen.findByText(/nothing has been played yet/i)).toBeInTheDocument();
    expect(screen.queryByRole("list")).not.toBeInTheDocument();
  });

  it("reports a failed read and tries again on request", async () => {
    const user = userEvent.setup();
    let failing = true;
    const { commands } = backend((command) => {
      if (failing && command === "history_albums") {
        return rejected({
          code: "STORAGE",
          message: "The history is unavailable.",
          retryable: true,
        });
      }
      return command === "history_recent" ? [played("Opening")] : [heard("a1", "Alpha")];
    });
    render(<HistoryContainer />);
    expect(await screen.findByRole("alert")).toHaveTextContent("The history is unavailable.");
    failing = false;

    await user.click(screen.getByRole("button", { name: "Try again" }));

    expect(await screen.findByRole("list", { name: "Heard in full" })).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(reads(commands)).toBe(2);
  });

  it("reads again when the record goes back and the turntable is idle", async () => {
    const { log, commands } = library();
    render(<HistoryContainer />);
    await screen.findByText(/^Alpha/);
    await act(() => emit("turntable://state", playing));
    expect(reads(commands)).toBe(1);

    log.albums = [heard("b2", "Bravo"), heard("a1", "Alpha")];
    await act(() => emit("turntable://state", idle));

    expect(await screen.findByText(/^Bravo/)).toBeInTheDocument();
    expect(screen.getByText(/^Alpha/)).toBeInTheDocument();
    expect(reads(commands)).toBe(2);
  });

  it("does not read again while the record only moves between phases", async () => {
    const { commands } = library();
    render(<HistoryContainer />);
    await screen.findByText(/^Alpha/);

    await act(() => emit("turntable://state", cued));
    await act(() => emit("turntable://state", playing));
    await act(() => emit("turntable://state", runout));

    expect(reads(commands)).toBe(1);
  });

  it("reads once for a record put back, however often the idle state repeats", async () => {
    const { commands } = library();
    render(<HistoryContainer />);
    await screen.findByText(/^Alpha/);
    await act(() => emit("turntable://state", playing));

    await act(() => emit("turntable://state", idle));
    await act(() => emit("turntable://state", idle));
    await act(() => emit("turntable://state", idle));

    await waitFor(() => expect(reads(commands)).toBe(2));
    await act(() => emit("turntable://state", idle));
    expect(reads(commands)).toBe(2);
  });

  it("reads again for each record that is put back", async () => {
    const { commands } = library();
    render(<HistoryContainer />);
    await screen.findByText(/^Alpha/);

    await act(() => emit("turntable://state", cued));
    await act(() => emit("turntable://state", idle));
    await act(() => emit("turntable://state", cued));
    await act(() => emit("turntable://state", idle));

    await waitFor(() => expect(reads(commands)).toBe(3));
  });

  it("stops listening to the turntable once it is gone", async () => {
    const { commands } = library();
    const { unmount } = render(<HistoryContainer />);
    await screen.findByText(/^Alpha/);
    await act(() => emit("turntable://state", playing));

    unmount();
    await emit("turntable://state", idle);

    expect(reads(commands)).toBe(1);
  });

  it("never asks the backend to play anything", async () => {
    const { commands } = library();
    render(<HistoryContainer />);
    await screen.findByText(/^Alpha/);
    await act(() => emit("turntable://state", playing));
    await act(() => emit("turntable://state", idle));

    expect(new Set(commands)).toEqual(new Set(["history_recent", "history_albums"]));
  });
});
