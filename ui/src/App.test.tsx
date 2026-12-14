import { emit } from "@tauri-apps/api/event";
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { act, cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { App } from "./App";
import type { HeardAlbumView } from "./ipc/bindings/HeardAlbumView";
import type { TurntableSnapshot } from "./ipc/bindings/TurntableSnapshot";
import { createPreferencesStore, DEFAULT_PREFERENCES } from "./features/preferences/preferencesStore";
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
const needleUp = snapshot({ phase: "needle_up", track: 1, track_ms: 20_000, side_ms: 320_000 });

const album = {
  id: "a1",
  title: "Alpha",
  artists: ["First Artist"],
  total_tracks: 3,
  image_url: null,
};

/** A backend with a Spotify session, one album and a turntable the test steers. */
function signedIn(
  turntable: { current: TurntableSnapshot },
  history: { albums: HeardAlbumView[] } = { albums: [] },
) {
  const commands: string[] = [];
  mockIPC(
    (command) => {
      if (command.startsWith("plugin:event|")) return undefined;
      commands.push(command);
      switch (command) {
        case "auth_status":
          return { state: "logged_in" };
        case "shelf_list":
        case "shelf_sync":
          return { state: "ready", albums: [album], stale: false };
        case "album_sides":
          return sides;
        case "history_recent":
          return [];
        case "history_albums":
          return history.albums;
        case "turntable_state":
          return turntable.current;
        case "turntable_load":
          turntable.current = cued;
          return cued;
        case "turntable_eject":
          turntable.current = idle;
          return idle;
        default:
          throw new Error(`unexpected command ${command}`);
      }
    },
    { shouldMockEvents: true },
  );
  return commands;
}

beforeEach(() => {
  mockIPC(
    (command) => {
      if (command === "auth_status") return { state: "logged_out" };
      if (command === "shelf_list") return { state: "logged_out" };
      if (command === "turntable_state") return idle;
      if (command === "history_recent" || command === "history_albums") return [];
      if (command.startsWith("plugin:event|")) return undefined;
      throw new Error(`unexpected command ${command}`);
    },
    { shouldMockEvents: true },
  );
});

afterEach(() => {
  // Unmount first: leaving the page unlistens, which needs the event mock.
  cleanup();
  clearMocks();
});

describe("App", () => {
  it("renders the idle shell without playing anything", async () => {
    render(<App />);
    expect(screen.getByRole("heading", { name: "Elepé" })).toBeInTheDocument();
    expect(await screen.findByText(/nothing is playing/i)).toBeInTheDocument();
    await screen.findByRole("button", { name: /connect to spotify/i });
  });

  it("shows the Spotify session panel from the backend state", async () => {
    render(<App />);

    expect(await screen.findByRole("heading", { name: /connect to spotify/i })).toBeInTheDocument();
  });

  it("asks for a login on the shelf instead of showing an empty one", async () => {
    render(<App />);

    expect(await screen.findByRole("heading", { name: /your shelf/i })).toBeInTheDocument();
    expect(await screen.findByText(/log in to spotify to see your shelf/i)).toBeInTheDocument();
    expect(screen.queryByText(/your shelf is empty/i)).not.toBeInTheDocument();
  });

  it("never uses the word playlist in user-facing copy", async () => {
    const { container } = render(<App />);
    await screen.findByRole("button", { name: /connect to spotify/i });

    expect(container.textContent ?? "").not.toMatch(/playlist/i);
  });
});

describe("App shelf and turntable", () => {
  it("shows the turntable instead of the shelf while a record is on the platter", async () => {
    const user = userEvent.setup();
    signedIn({ current: idle });
    render(<App />);
    await user.click(await screen.findByRole("button", { name: /alpha/i }));
    expect(screen.getByRole("heading", { name: /your shelf/i })).toBeVisible();

    await user.click(await screen.findByRole("button", { name: "Put on the turntable" }));

    const heading = await screen.findByRole("heading", { name: /side a on the platter/i });
    expect(heading).toBeVisible();
    expect(heading).toHaveFocus();
    expect(screen.queryByRole("heading", { name: /your shelf/i })).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: /your shelf/i, hidden: true })).not.toBeVisible();
  });

  it("brings the same shelf back, sleeve open and not reloaded, when the record is put back", async () => {
    const user = userEvent.setup();
    const commands = signedIn({ current: idle });
    render(<App />);
    await user.click(await screen.findByRole("button", { name: /alpha/i }));
    await user.click(await screen.findByRole("button", { name: "Put on the turntable" }));

    await user.click(await screen.findByRole("button", { name: "Put back in the sleeve" }));

    expect(await screen.findByRole("heading", { name: /your shelf/i })).toBeVisible();
    expect(screen.getByRole("heading", { name: "Alpha" })).toBeVisible();
    expect(commands.filter((c) => c === "shelf_list")).toHaveLength(1);
    expect(commands.filter((c) => c === "shelf_sync")).toHaveLength(1);
  });

  it("opens straight on the turntable when a record is already on the platter", async () => {
    signedIn({ current: cued });
    render(<App />);

    expect(await screen.findByRole("heading", { name: /side a on the platter/i })).toBeVisible();
    expect(screen.queryByRole("heading", { name: /your shelf/i })).not.toBeInTheDocument();
  });

  it("cancels a needle-lift confirmation with Escape without closing the sleeve on the shelf", async () => {
    const user = userEvent.setup();
    const turntable = { current: idle };
    signedIn(turntable);
    render(<App />);
    await user.click(await screen.findByRole("button", { name: /alpha/i }));
    await user.click(await screen.findByRole("button", { name: "Put on the turntable" }));
    await act(() => emit("turntable://state", needleUp));
    await user.click(await screen.findByRole("button", { name: "Open the back of the sleeve" }));
    await user.click(await screen.findByRole("button", { name: /^closing/i }));
    expect(screen.getByText(/move the needle to “closing”/i)).toHaveFocus();

    await user.keyboard("{Escape}");
    await user.click(screen.getByRole("button", { name: "Put back in the sleeve" }));

    expect(screen.queryByText(/move the needle to/i)).not.toBeInTheDocument();
    expect(await screen.findByRole("heading", { name: "Alpha" })).toBeVisible();
  });
});

describe("App history", () => {
  const heard = (title: string): HeardAlbumView => ({
    album_id: title.toLowerCase(),
    title,
    artists: ["First Artist"],
    completed_at: "2026-10-08T12:00:00.000Z",
  });

  it("shows the listening history in place of the shelf after the History key", async () => {
    const user = userEvent.setup();
    signedIn({ current: idle }, { albums: [heard("Gamma")] });
    render(<App />);

    await user.click(await screen.findByRole("button", { name: "History" }));

    expect(await screen.findByRole("list", { name: "Heard in full" })).toHaveTextContent("Gamma");
    expect(screen.getByRole("heading", { name: /your shelf/i, hidden: true })).not.toBeVisible();
  });

  it("shows the history with nothing playing and no play command", async () => {
    const user = userEvent.setup();
    const commands = signedIn({ current: idle });
    render(<App />);

    await user.click(await screen.findByRole("button", { name: "History" }));

    expect(await screen.findByText(/nothing has been played yet/i)).toBeInTheDocument();
    expect(commands.filter((c) => c.startsWith("turntable_") && c !== "turntable_state")).toEqual(
      [],
    );
  });

  it("gives the window to the turntable while a record is on the platter", async () => {
    signedIn({ current: cued });
    render(<App />);

    await screen.findByRole("heading", { name: /side a on the platter/i });
    expect(screen.queryByRole("heading", { name: "Listening history" })).not.toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "Listening history", hidden: true }),
    ).not.toBeVisible();
  });

  it("adds an album heard in full when its record goes back, without a restart", async () => {
    const user = userEvent.setup();
    const history = { albums: [] as HeardAlbumView[] };
    const commands = signedIn({ current: idle }, history);
    render(<App />);
    await user.click(await screen.findByRole("button", { name: /alpha/i }));
    await user.click(await screen.findByRole("button", { name: "Put on the turntable" }));
    await screen.findByRole("heading", { name: /side a on the platter/i });
    history.albums = [heard("Alpha")];

    await user.click(await screen.findByRole("button", { name: "Put back in the sleeve" }));
    await act(() => emit("turntable://state", idle));

    await user.click(await screen.findByRole("button", { name: "History" }));
    const list = await screen.findByRole("list", { name: "Heard in full" });
    expect(list).toHaveTextContent("Alpha");
    expect(commands.filter((c) => c === "history_albums")).toHaveLength(2);
  });
});

describe("App top bar", () => {
  it("mounts the top bar with its wordmark and its four buttons ahead of the content", async () => {
    const { container } = render(<App />);
    await screen.findByRole("button", { name: /connect to spotify/i });

    const bar = screen.getByRole("banner");
    expect(within(bar).getByText("elepé")).toBeInTheDocument();
    expect(within(bar).getAllByRole("button").map((b) => b.getAttribute("aria-label"))).toEqual([
      "Settings",
      "Always on top",
      "Minimize",
      "Close",
    ]);
    expect(bar.compareDocumentPosition(screen.getByRole("main"))).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
    expect(container.firstElementChild).toBe(bar);
  });

  it("drags the window by the bar, not by the content", async () => {
    const { container } = render(<App />);
    await screen.findByRole("button", { name: /connect to spotify/i });

    const regions = [...container.querySelectorAll("[data-tauri-drag-region]")];
    expect(regions).toEqual([screen.getByRole("banner")]);
    expect(screen.getByRole("main")).not.toHaveAttribute("data-tauri-drag-region");
  });

  it("pins the window through the preferences it is given", async () => {
    const user = userEvent.setup();
    const sent: unknown[] = [];
    const preferences = createPreferencesStore({
      get: () => Promise.resolve(DEFAULT_PREFERENCES),
      set: (next) => {
        sent.push(next);
        return Promise.resolve(next);
      },
    });
    render(<App preferences={preferences} />);
    await screen.findByRole("button", { name: /connect to spotify/i });

    await user.click(screen.getByRole("button", { name: "Always on top" }));

    expect(sent).toEqual([{ ...DEFAULT_PREFERENCES, alwaysOnTop: true }]);
    expect(await screen.findByRole("button", { name: "Always on top", pressed: true })).toBeVisible();
  });
});

describe("App device frame", () => {
  it("is one stage the size of the art, holding the scene, the display and the panel", async () => {
    const { container } = render(<App />);
    await screen.findByRole("button", { name: /connect to spotify/i });

    const main = screen.getByRole("main");
    expect(main).toHaveClass("device");
    expect(main).toHaveStyle({ "--art-w": "200", "--art-h": "300" });
    expect(main.querySelector(".scene")).not.toBeNull();
    expect(main.querySelector(".display")).not.toBeNull();
    expect(main.querySelector(".panel")).not.toBeNull();
    expect(container.querySelectorAll("main")).toHaveLength(1);
  });

  it("shows the turntable text inside the display", async () => {
    render(<App />);

    const display = (await screen.findByText(/nothing is playing/i)).closest(".display");
    expect(display).not.toBeNull();
    expect(
      within(display as HTMLElement).getByRole("heading", { name: /the platter is empty/i }),
    ).toBeInTheDocument();
  });

  it("keeps the session and the shelf in the panel, not in the display", async () => {
    render(<App />);

    const panel = (await screen.findByRole("heading", { name: /connect to spotify/i })).closest(
      ".panel",
    ) as HTMLElement;
    expect(panel).not.toBeNull();
    expect(panel.closest(".display")).toBeNull();
    expect(within(panel).getByRole("heading", { name: /your shelf/i })).toBeInTheDocument();
  });

  it("hides the panel and gives the platter to the record while one is loaded", async () => {
    signedIn({ current: cued });
    render(<App />);

    await screen.findByRole("heading", { name: /side a on the platter/i });
    const panel = document.querySelector<HTMLElement>(".panel")!;
    expect(panel).not.toBeVisible();
  });
});
