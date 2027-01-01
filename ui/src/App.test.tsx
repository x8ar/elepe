import { emit } from "@tauri-apps/api/event";
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { App } from "./App";
import type { HeardAlbumView } from "./ipc/bindings/HeardAlbumView";
import type { TurntableSnapshot } from "./ipc/bindings/TurntableSnapshot";
import { createPreferencesStore, DEFAULT_PREFERENCES } from "./features/preferences/preferencesStore";
import { reduceMotion, restoreMotion, sides, snapshot } from "./features/turntable/testFixtures";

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
          return { revision: 1, state: "logged_in", account: null };
        case "shelf_list":
        case "shelf_sync":
          return { state: "ready", albums: [album], stale: false, problem: null };
        case "album_sides":
          return sides;
        case "history_recent":
          return [];
        case "history_albums":
          return history.albums;
        case "turntable_state":
          return turntable.current;
        case "volume_get":
          return { state: "level", percent: 50 };
        case "turntable_load":
          turntable.current = cued;
          return cued;
        case "auth_logout":
          return { revision: 2, login: null, state: "logged_out", ended: false };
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

const originalWidth = window.innerWidth;

beforeEach(() => {
  reduceMotion();
  mockIPC(
    (command) => {
      if (command === "auth_status") return { state: "logged_out" };
      if (command === "shelf_list") return { state: "logged_out" };
      if (command === "turntable_state") return idle;
      if (command === "volume_get") return { state: "no_device" };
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
  restoreMotion();
  window.innerWidth = originalWidth;
});

describe("App", () => {
  it("renders the idle shell without playing anything", async () => {
    render(<App />);
    expect(screen.getByRole("heading", { name: "Elepé" })).toBeInTheDocument();
    expect(await screen.findByText(/connect to spotify first/i)).toBeInTheDocument();
    await screen.findByRole("button", { name: /connect to spotify/i });
  });

  it("shows the Spotify session panel from the backend state", async () => {
    render(<App />);

    expect(await screen.findByRole("heading", { name: /connect to spotify/i })).toBeInTheDocument();
  });

  it("shows the connect gate in place of the shelf, not an empty shelf", async () => {
    render(<App />);

    expect(await screen.findByRole("heading", { name: /connect to spotify/i })).toBeVisible();
    expect(screen.getByRole("heading", { name: /your shelf/i, hidden: true })).not.toBeVisible();
    expect(screen.queryByRole("button", { name: "History" })).toBeNull();
    expect(screen.queryByText(/your shelf is empty/i)).not.toBeInTheDocument();
  });

  it("never uses the word playlist in user-facing copy", async () => {
    const { container } = render(<App />);
    await screen.findByRole("button", { name: /connect to spotify/i });

    expect(container.textContent ?? "").not.toMatch(/playlist/i);
  });
});

describe("App shelf and turntable", () => {
  it("takes the gate away and shows the shelf once the session is connected", async () => {
    signedIn({ current: idle });
    window.innerWidth = 600;
    const { container } = render(<App />);

    expect(await screen.findByRole("heading", { name: /your shelf/i })).toBeVisible();
    expect(screen.queryByRole("heading", { name: /connected to spotify/i })).toBeNull();
    // nothing sits above the shelf, so the cover has the whole panel (3x pixel)
    expect(container.querySelector<HTMLElement>(".crate")!.style.getPropertyValue("--crate-cover")).toBe("110");
  });

  it("shows the turntable instead of the shelf while a record is on the platter", async () => {
    const user = userEvent.setup();
    signedIn({ current: idle });
    render(<App />);
    await user.click(await screen.findByRole("button", { name: /alpha/i }));
    expect(screen.getByRole("heading", { name: /your shelf/i })).toBeVisible();

    await user.click(await screen.findByRole("button", { name: "Put it on the turntable" }));

    const heading = await screen.findByRole("heading", { name: /side a on the platter/i });
    expect(heading).toBeVisible();
    expect(heading).toHaveFocus();
    expect(screen.queryByRole("heading", { name: /your shelf/i })).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: /your shelf/i, hidden: true })).not.toBeVisible();
  });

  it("brings the same shelf back, on the crate with the album's cover and the sleeve closed, not reloaded, when the record is put back (R3-6)", async () => {
    const user = userEvent.setup();
    const commands = signedIn({ current: idle });
    render(<App />);
    await user.click(await screen.findByRole("button", { name: /alpha/i }));
    await user.click(await screen.findByRole("button", { name: "Put it on the turntable" }));

    await user.click(await screen.findByRole("button", { name: "Put back in the sleeve" }));

    expect(await screen.findByRole("heading", { name: /your shelf/i })).toBeVisible();
    // The open sleeve was closed by the load, so the eject ends on the crate, showing the album that was on the platter.
    expect(screen.getByRole("button", { name: "Open the sleeve of Alpha" })).toBeVisible();
    expect(screen.queryByRole("heading", { name: "Alpha" })).toBeNull();
    expect(commands.filter((c) => c === "shelf_list")).toHaveLength(1);
    expect(commands.filter((c) => c === "shelf_sync")).toHaveLength(1);
  });

  it("opens straight on the turntable when a record is already on the platter", async () => {
    signedIn({ current: cued });
    render(<App />);

    expect(await screen.findByRole("heading", { name: /side a on the platter/i })).toBeVisible();
    expect(screen.queryByRole("heading", { name: /your shelf/i })).not.toBeInTheDocument();
  });

  it("cancels a needle-lift confirmation with Escape without closing the back of the sleeve, and the record goes back to the crate", async () => {
    const user = userEvent.setup();
    const turntable = { current: idle };
    signedIn(turntable);
    render(<App />);
    await user.click(await screen.findByRole("button", { name: /alpha/i }));
    await user.click(await screen.findByRole("button", { name: "Put it on the turntable" }));
    await act(() => emit("turntable://state", needleUp));
    await user.click(await screen.findByRole("button", { name: "Open the back of the sleeve" }));
    await user.click(await screen.findByRole("button", { name: /^closing/i }));
    expect(screen.getByText(/move the needle to “closing”/i).closest("p")).toHaveFocus();

    await user.keyboard("{Escape}");
    // The back of the sleeve stays out (and covers the strip) until it is closed.
    expect(screen.queryByText(/move the needle to/i)).not.toBeInTheDocument();
    const back = screen.getByRole("dialog", { name: "Back of the sleeve" });
    await user.click(within(back).getByRole("button", { name: "Close" }));
    await user.click(screen.getByRole("button", { name: "Put back in the sleeve" }));

    expect(await screen.findByRole("button", { name: "Open the sleeve of Alpha" })).toBeVisible();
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
    await user.click(await screen.findByRole("button", { name: "Put it on the turntable" }));
    await screen.findByRole("heading", { name: /side a on the platter/i });
    history.albums = [heard("Alpha")];

    await user.click(await screen.findByRole("button", { name: "Put back in the sleeve" }));
    await act(() => emit("turntable://state", idle));

    // the eject ends on the crate, whose History key is there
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

    const display = (await screen.findByText(/connect to spotify first/i)).closest(".display");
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
    // logged out, the gate holds the panel and the shelf waits behind it
    expect(within(panel).getByRole("heading", { name: /your shelf/i, hidden: true })).not.toBeVisible();
  });

  it("hides the panel and gives the platter to the record while one is loaded", async () => {
    signedIn({ current: cued });
    render(<App />);

    await screen.findByRole("heading", { name: /side a on the platter/i });
    const panel = document.querySelector<HTMLElement>(".panel")!;
    expect(panel).not.toBeVisible();
  });
});

describe("App screen states", () => {
  const displayRow = (container: HTMLElement, row: number) =>
    container.querySelectorAll(".display .display__row")[row]!.querySelector(".marquee")
      ?.getAttribute("aria-label");
  const displayRow2 = (container: HTMLElement) => displayRow(container, 1);

  it("each state renders its copy in the display row, panel or status line assigned to it", async () => {
    // Logged out: the display's second row says to connect first, the panel holds the gate and the shelf copy.
    const out = render(<App />);
    expect(await screen.findByText(/log in to spotify to see your shelf/i)).toBeInTheDocument();
    expect(displayRow2(out.container)).toBe("Connect to Spotify first.");
    expect(out.container.querySelector(".display")).not.toHaveTextContent(/log in to spotify/i);
    out.unmount();
    clearMocks();

    // A turntable fault is told in the display, not in the panel.
    signedIn({ current: snapshot({ phase: "cued", fault: "no_device", track: null }) });
    const faulty = render(<App />);
    await screen.findByRole("heading", { name: /side a on the platter/i });
    expect(displayRow(faulty.container, 0)).toBe("Spotify is not open.");
    expect(displayRow2(faulty.container)).toBe("Open it, then retry.");
    expect(faulty.container.querySelector(".device__panel")).not.toHaveTextContent(/is not open/i);
  });

  it("a stale shelf says so in the panel's status line, not on the display", async () => {
    mockIPC(
      (command) => {
        if (command.startsWith("plugin:event|")) return undefined;
        switch (command) {
          case "auth_status":
            return { state: "logged_in", account: null };
          case "shelf_list":
          case "shelf_sync":
            return { state: "ready", albums: [album], stale: true, problem: null };
          case "turntable_state":
            return idle;
          case "volume_get":
            return { state: "no_device" };
          case "history_recent":
          case "history_albums":
            return [];
          default:
            throw new Error(`unexpected command ${command}`);
        }
      },
      { shouldMockEvents: true },
    );
    const { container } = render(<App />);

    const panel = container.querySelector<HTMLElement>(".device__panel")!;
    const notice = await within(panel).findByRole("status");
    expect(container.querySelector(".display")).not.toContainElement(notice);
  });

  it("no state puts a wrapping paragraph on the display", async () => {
    signedIn({ current: needleUp });
    const { container } = render(<App />);
    await screen.findByRole("heading", { name: /needle up on side a/i });

    const paragraphs = [...container.querySelectorAll(".display p")];
    for (const paragraph of paragraphs) expect(paragraph).toHaveClass("sr-only");
    expect(container.querySelectorAll(".display .display__row")).toHaveLength(2);
  });
});

describe("App display while Spotify is not connected", () => {
  const CONNECT = "Connect to Spotify first.";
  const PUT = "Put a record on.";
  const never = () => new Promise<never>(() => undefined);
  const failure = (code: string) => () => Promise.reject({ code, message: "No luck.", retryable: true });

  /** A backend with an empty platter whose session commands answer as given. */
  function session(status: () => unknown, login: () => unknown = never) {
    mockIPC(
      (command) => {
        if (command.startsWith("plugin:event|")) return undefined;
        if (command === "auth_status") return status();
        if (command === "auth_login") return login();
        if (command === "turntable_state") return idle;
        if (command === "volume_get") return { state: "no_device" };
        if (command === "shelf_list" || command === "shelf_sync")
          return { state: "ready", albums: [], stale: false, problem: null };
        if (command === "history_recent" || command === "history_albums") return [];
        throw new Error(`unexpected command ${command}`);
      },
      { shouldMockEvents: true },
    );
  }

  const row = (container: HTMLElement, at: number) =>
    container.querySelectorAll(".display .display__row")[at]!.querySelector(".marquee")?.getAttribute("aria-label");
  /** Lets every answer that is ready arrive. */
  const settle = () => act(() => new Promise<void>((done) => setTimeout(done, 0)));
  const loggedOut = () => ({ state: "logged_out" });
  const loggedIn = () => ({ state: "logged_in", account: null });

  it.each([
    ["logged out", loggedOut, false],
    ["connecting", loggedOut, true],
    ["missing a client ID", () => ({ state: "missing_client_id" }), false],
    ["in error", failure("NETWORK"), false],
  ] as const)("says to connect first while the session is %s", async (_name, status, connect) => {
    session(status);
    const { container } = render(<App />);
    await settle();
    if (connect) await userEvent.setup().click(screen.getByRole("button", { name: "Connect to Spotify" }));

    expect([row(container, 0), row(container, 1)]).toEqual(["The platter is empty", CONNECT]);
  });

  it("says to connect first after the access was denied", async () => {
    session(loggedOut, failure("LOGIN_DENIED"));
    const { container } = render(<App />);
    await settle();
    await userEvent.setup().click(screen.getByRole("button", { name: "Connect to Spotify" }));

    expect(await screen.findByRole("heading", { name: "Not connected" })).toBeInTheDocument();
    expect(row(container, 1)).toBe(CONNECT);
  });

  it.each([
    ["still being checked", never],
    ["connected", loggedIn],
  ] as const)("asks for a record while the session is %s", async (_name, status) => {
    session(status);
    const { container } = render(<App />);
    await settle();

    expect([row(container, 0), row(container, 1)]).toEqual(["The platter is empty", PUT]);
  });

  it("shows no frame with the connect text when the check ends connected", async () => {
    let answer!: (snapshot: unknown) => void;
    session(() => new Promise((done) => (answer = done)));
    const { container } = render(<App />);
    await settle();
    expect(row(container, 1)).toBe(PUT);

    const seen: (string | null | undefined)[] = [];
    const observer = new MutationObserver(() => seen.push(row(container, 1)));
    observer.observe(container, { subtree: true, childList: true, attributes: true, characterData: true });
    await act(async () => answer(loggedIn()));
    await settle();
    observer.disconnect();

    expect(seen.length).toBeGreaterThan(0);
    expect(seen).not.toContain(CONNECT);
    expect(row(container, 1)).toBe(PUT);
  });

  it.each([
    ["the display's heading", () => screen.getByRole("heading", { name: "The platter is empty" })],
    ["a top bar button", () => screen.getByRole("button", { name: "Settings" })],
  ] as const)("changes row 2 when the session connects, leaving focus on %s and the live regions alone", async (_name, target) => {
    let connect!: (snapshot: unknown) => void;
    session(loggedOut, () => new Promise((done) => (connect = done)));
    const { container } = render(<App />);
    await settle();
    fireEvent.click(screen.getByRole("button", { name: "Connect to Spotify" }));
    await settle();
    const focused = target();
    act(() => focused.focus());
    const live = () =>
      [...container.querySelectorAll(".display [aria-live], .display [role=status], .display [role=alert]")].map(
        (region) => region.textContent,
      );
    const before = live();
    expect(row(container, 1)).toBe(CONNECT);

    await act(async () => connect({ outcome: "connected", auth: loggedIn() }));
    await settle();

    expect(row(container, 1)).toBe(PUT);
    expect(document.activeElement).toBe(focused);
    expect(live()).toEqual(before);
    const line = container.querySelectorAll(".display .display__row")[1]!.querySelector(".marquee")!;
    expect(line.closest("[aria-live], [role=status], [role=alert]")).toBeNull();
  });
});

describe("App follows the session it is told about", () => {
  it("loads the shelf once for each new session, and not for the name that follows", async () => {
    const commands = signedIn({ current: idle });
    render(<App />);
    await screen.findByRole("button", { name: /alpha/i });
    const tell = (revision: number, session: object) =>
      act(async () => {
        await emit("auth://changed", { revision, login: null, ...session });
        await new Promise<void>((done) => setTimeout(done, 0));
      });
    const synced = () => commands.filter((command) => command === "shelf_sync").length;
    const inside = (account: string | null) => ({ state: "logged_in", account });

    await tell(1, inside(null));
    await tell(1, inside("Fixture Listener"));
    expect(synced()).toBe(1);

    await tell(2, { state: "logged_out", ended: true });
    expect(screen.getByRole("button", { name: "Connect to Spotify" })).toBeInTheDocument();
    await tell(3, inside(null));
    await tell(3, inside("Fixture Listener"));

    expect(synced()).toBe(2);
  });
});

describe("App when the connection is lost with a record on the platter", () => {
  const playing = snapshot({ phase: "playing" });
  const row = (container: HTMLElement, at: number) =>
    container.querySelectorAll(".display .display__row")[at]!.querySelector(".marquee")?.getAttribute("aria-label");
  const tell = (session: object) =>
    act(async () => {
      await emit("auth://changed", { revision: 2, login: null, ...session });
      await new Promise<void>((done) => setTimeout(done, 0));
    });
  /** A record on, then the session is lost as `lose` does it, then the record goes back. */
  async function losesIt(turntable: TurntableSnapshot, title: string, lose: () => Promise<unknown>) {
    const user = userEvent.setup();
    const commands = signedIn({ current: turntable });
    const { container } = render(<App />);
    await screen.findByRole("button", { name: /^put back/i });
    const before = commands.length;

    await lose();

    expect([row(container, 0), row(container, 1)]).toEqual([title, "Put the record back."]);
    await user.click(screen.getByRole("button", { name: /^put back/i }));
    await act(() => new Promise<void>((done) => setTimeout(done, 0)));
    // Nothing is asked of the player but to put the record back.
    expect(commands.slice(before).filter((command) => /^(turntable_|shelf_sync)/.test(command))).toEqual([
      "turntable_eject",
    ]);
  }

  it.each([
    ["needle up", needleUp],
    ["cued", cued],
    ["at the runout", snapshot({ phase: "runout", track: 2 })],
  ] as const)("an ended login, %s: the record goes back to Connect again and focus is on its key", async (_name, turntable) => {
    await losesIt(turntable, "Your login ended.", () => tell({ state: "logged_out", ended: true }));

    expect(screen.getByRole("heading", { name: "Connect again" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Connect to Spotify" })).toHaveFocus();
  });

  it("an unknown Client ID: the record goes back to Set up again, with its key in focus", async () => {
    await losesIt(needleUp, "Set up Spotify again.", () => tell({ state: "client_id_unknown" }));

    expect(screen.getByRole("heading", { name: "Set up again" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Set up again" })).toHaveFocus();
  });

  it("logged out by hand in Settings: says so, and not that the login ended", async () => {
    const user = userEvent.setup();
    await losesIt(needleUp, "You are logged out.", async () => {
      await user.click(screen.getByRole("button", { name: "Settings" }));
      await user.click(screen.getByRole("button", { name: "Log out" }));
      await user.click(screen.getByRole("button", { name: "Keep my shelf" }));
    });

    expect(screen.getByRole("heading", { name: "Connect to Spotify" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Connect to Spotify" })).toHaveFocus();
  });

  it("an ended login during a side sends no command of the turntable", async () => {
    const commands = signedIn({ current: playing });
    const { container } = render(<App />);
    await screen.findByRole("button", { name: "Lift the needle" });
    const before = commands.length;

    await tell({ state: "logged_out", ended: true });

    expect([row(container, 0), row(container, 1)]).toEqual(["Your login ended.", "Put the record back."]);
    expect(commands.slice(before)).toEqual([]);
  });
});

describe("App with the box for the Client ID", () => {
  const ID = "0123456789abcdef0123456789abcdef";

  /** A copy with no Client ID, whose login connects. */
  function noClientId() {
    const commands: string[] = [];
    mockIPC(
      (command) => {
        if (command.startsWith("plugin:event|")) return undefined;
        commands.push(command);
        switch (command) {
          case "auth_status":
            return { revision: 1, login: null, state: "missing_client_id" };
          case "auth_login":
            return { outcome: "connected", auth: { revision: 2, login: null, state: "logged_in", account: null } };
          case "shelf_list":
          case "shelf_sync":
            return { state: "ready", albums: [album], stale: false, problem: null };
          case "history_recent":
          case "history_albums":
            return [];
          case "volume_get":
            return { state: "no_device" };
          default:
            return idle;
        }
      },
      { shouldMockEvents: true },
    );
    return commands;
  }

  const box = () => screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Client ID" });

  it("a first start shows what to agree to in place of the shelf, with nothing played", async () => {
    const commands = noClientId();
    render(<App />);

    expect(await screen.findByRole("heading", { name: "Before you start" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /alpha/i })).not.toBeInTheDocument();
    expect(commands.filter((command) => /^turntable_(?!state)/.test(command))).toEqual([]);
    expect(commands).not.toContain("auth_login");
    expect(commands).not.toContain("spotify_dashboard_open");
  });

  it("keeps step 4 while the listener goes to another window and to Settings, and back", async () => {
    const user = userEvent.setup();
    noClientId();
    render(<App />);
    await user.click(await screen.findByRole("button", { name: "I agree" }));
    await user.click(screen.getByRole("button", { name: "Start" }));
    for (let step = 1; step < 4; step += 1) await user.click(screen.getByRole("button", { name: "Next" }));

    await act(() => {
      window.dispatchEvent(new Event("blur"));
      window.dispatchEvent(new Event("focus"));
      return Promise.resolve();
    });
    await user.click(screen.getByRole("button", { name: "Settings" }));
    await user.keyboard("{Escape}");

    expect(screen.getByRole("heading", { name: "Save Step 4 of 5" })).toBeInTheDocument();
  });

  it("keeps the page and its text while Settings is open, and Escape closes Settings first", async () => {
    const user = userEvent.setup();
    noClientId();
    render(<App />);
    await user.click(await screen.findByRole("button", { name: "I agree" }));
    await user.click(screen.getByRole("button", { name: "I have a Client ID" }));
    await user.click(box());
    await user.paste(ID);

    await user.click(screen.getByRole("button", { name: "Settings" }));
    expect(screen.getByRole("region", { name: "Settings" }).textContent).not.toContain(ID);
    await user.keyboard("{Escape}");

    expect(box().value).toBe(ID);
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
  });

  it("shows the shelf once the ID is accepted, with nothing played and the ID nowhere", async () => {
    const user = userEvent.setup();
    const commands = noClientId();
    const { container } = render(<App />);
    await user.click(await screen.findByRole("button", { name: "I agree" }));
    await user.click(screen.getByRole("button", { name: "I have a Client ID" }));
    await user.click(box());
    await user.paste(ID);

    await user.keyboard("{Enter}");

    expect(await screen.findByRole("button", { name: /alpha/i })).toBeInTheDocument();
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    expect(commands.filter((command) => /^turntable_(?!state)/.test(command))).toEqual([]);
    await user.click(screen.getByRole("button", { name: "Settings" }));
    expect(container.ownerDocument.body.innerHTML).not.toContain(ID);
  });
});
