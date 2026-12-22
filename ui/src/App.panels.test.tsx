import { emit } from "@tauri-apps/api/event";
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { App } from "./App";
import type { TurntableSnapshot } from "./ipc/bindings/TurntableSnapshot";
import { panelRects, sleeveCard, type Rect } from "./features/turntable/scene/layout";
import { reduceMotion, restoreMotion, sides, snapshot } from "./features/turntable/testFixtures";

// The panels (G3 F1, F13, F16, R3-7): the crate, the open sleeve, the history and
// the gate share one full-height rect that covers the deck down to row 295, so the
// fader is inert under each of them and operable again with a record on; the sleeve
// back keeps its own rect, which ends above the fader row (row 234), and Settings has
// one rect that ends at row 295, with or without a record;
// what a panel covers (the strip, the arm layers) is not drawn and the strip is
// inert while it is, and focus lands on a visible key.

const idle = snapshot({
  phase: "idle",
  album_id: null,
  side: null,
  track: null,
  track_ms: null,
  side_ms: null,
});
const cued = snapshot({ phase: "cued", track: null, track_ms: null, side_ms: null });
const album = { id: "a1", title: "Alpha", artists: ["First Artist"], total_tracks: 3, image_url: null };

interface Backend {
  turntable: TurntableSnapshot | "fails" | "stuck";
  shelf: "ok" | "fails";
  loggedIn: boolean;
  /** The albums of the shelf. */
  albums: (typeof album)[];
  /** What `album_sides` answers, for any album. */
  sides: typeof sides;
  /** `turntable_load` fails with a retryable problem. */
  load: "ok" | "fails";
  /** The shelf's answer waits for this. */
  held: Promise<void> | null;
}

/** A backend with one album; the turntable can be steered, or made to fail (with a retry, or for good). */
function backend(options: Partial<Backend> = {}) {
  const state: Backend = { turntable: idle, shelf: "ok", loggedIn: true, albums: [album], load: "ok", held: null, sides, ...options };
  const commands: string[] = [];
  mockIPC(
    async (command, payload) => {
      if (command.startsWith("plugin:event|")) return undefined;
      commands.push(command);
      switch (command) {
        case "auth_status":
          return state.loggedIn ? { state: "logged_in", account: null } : { state: "logged_out" };
        case "shelf_list":
        case "shelf_sync":
          if (state.shelf === "fails") {
            throw { code: "NETWORK", message: "Spotify could not be reached.", retryable: true };
          }
          if (state.held) await state.held;
          return state.loggedIn ? { state: "ready", albums: state.albums, stale: false, problem: null } : { state: "logged_out" };
        case "album_sides":
          return { ...state.sides, album_id: (payload as { albumId: string }).albumId };
        case "history_recent":
        case "history_albums":
          return [];
        case "volume_get":
          return { state: "level", percent: 50 };
        case "turntable_state":
          if (state.turntable === "fails") {
            throw { code: "NETWORK", message: "Spotify could not be reached.", retryable: true };
          }
          if (state.turntable === "stuck") {
            throw { code: "UNEXPECTED", message: "The turntable broke.", retryable: false };
          }
          return state.turntable;
        case "turntable_load": {
          if (state.load === "fails") throw { code: "NETWORK", message: "Spotify could not be reached.", retryable: true };
          const loaded = { ...cued, album_id: (payload as { albumId: string }).albumId };
          state.turntable = loaded;
          return loaded;
        }
        case "turntable_eject":
          state.turntable = idle;
          return idle;
        default:
          throw new Error(`unexpected command ${command}`);
      }
    },
    { shouldMockEvents: true },
  );
  return { commands, state };
}

const originalWidth = window.innerWidth;

beforeEach(() => reduceMotion());

afterEach(() => {
  cleanup();
  clearMocks();
  restoreMotion();
  window.innerWidth = originalWidth;
});

/** The rect a placed box carries, read from its custom properties. */
function placedRect(element: Element): Rect {
  const style = (element as HTMLElement).style;
  const [x, y, w, h] = ["--x", "--y", "--w", "--h"].map((name) => Number(style.getPropertyValue(name)));
  return { x: x!, y: y!, w: w!, h: h! };
}

const slider = () => screen.getByRole("slider", { name: "Volume" });
const strip = (container: HTMLElement) => container.querySelector(".turntable__actions")!;
const inertAncestor = (element: Element) => element.closest("[inert]");

describe("each panel box equals its layout rect at every view", () => {
  it("the shelf, the history and the open sleeve sit on the shelf rect", async () => {
    const user = userEvent.setup();
    backend();
    const { container } = render(<App />);
    await screen.findByRole("heading", { name: /your shelf/i });
    const panel = container.querySelector(".device__panel")!;

    expect(placedRect(panel)).toEqual(panelRects.shelf);

    await user.click(screen.getByRole("button", { name: "History" }));
    expect(placedRect(panel)).toEqual(panelRects.history);

    await user.click(screen.getByRole("button", { name: "Back to the shelf" }));
    await user.click(await screen.findByRole("button", { name: /alpha/i }));
    expect(await screen.findByRole("button", { name: "Put it on the turntable" })).toBeVisible();
    expect(placedRect(panel)).toEqual(panelRects.sleeve);
  });

  it("the gate is on the same rect as the shelf", async () => {
    backend({ loggedIn: false });
    const { container } = render(<App />);
    await screen.findByRole("button", { name: /connect to spotify/i });

    expect(placedRect(container.querySelector(".device__panel")!)).toEqual(panelRects.shelf);
  });

  it("the panel is {10, 64, 180, 231} in the crate, the open sleeve, the history and the gate (R3-7)", async () => {
    const user = userEvent.setup();
    const FULL = { x: 10, y: 64, w: 180, h: 231 };
    backend();
    const { container } = render(<App />);
    await screen.findByRole("heading", { name: /your shelf/i });
    const panel = () => placedRect(container.querySelector(".device__panel")!);
    const seen = [panel()];

    await user.click(screen.getByRole("button", { name: "History" }));
    seen.push(panel());
    await user.click(screen.getByRole("button", { name: "Back to the shelf" }));
    await user.click(await screen.findByRole("button", { name: /alpha/i }));
    await screen.findByRole("button", { name: "Put it on the turntable" });
    seen.push(panel());
    cleanup();
    backend({ loggedIn: false });
    const gate = render(<App />);
    await screen.findByRole("button", { name: /connect to spotify/i });
    seen.push(placedRect(gate.container.querySelector(".device__panel")!));

    expect(seen).toEqual([FULL, FULL, FULL, FULL]);
    expect([panelRects.shelf, panelRects.history, panelRects.sleeve]).toEqual([FULL, FULL, FULL]);
  });

  it("Settings ends at row 295 over the crate, the open sleeve, the history and the gate", async () => {
    const user = userEvent.setup();
    const OVER = { x: 10, y: 20, w: 180, h: 275 };
    backend();
    const { container } = render(<App />);
    await screen.findByRole("heading", { name: /your shelf/i });
    const settings = () => screen.getByRole("region", { name: "Settings" });
    const seen: Rect[] = [];

    // over the crate
    await user.click(screen.getByRole("button", { name: "Settings" }));
    seen.push(placedRect(settings()));
    // it covers the shelf panel: its box holds the panel's, so none of the panel's keys shows under it
    const panel = placedRect(container.querySelector(".device__panel")!);
    expect(OVER.y + OVER.h).toBe(panel.y + panel.h);
    await user.keyboard("{Escape}");

    // over the history
    await user.click(screen.getByRole("button", { name: "History" }));
    await user.click(screen.getByRole("button", { name: "Settings" }));
    seen.push(placedRect(settings()));
    await user.keyboard("{Escape}");

    // over the open sleeve
    await user.click(screen.getByRole("button", { name: "Back to the shelf" }));
    await user.click(await screen.findByRole("button", { name: /alpha/i }));
    await screen.findByRole("button", { name: "Put it on the turntable" });
    await user.click(screen.getByRole("button", { name: "Settings" }));
    seen.push(placedRect(settings()));
    cleanup();

    // over the gate
    backend({ loggedIn: false });
    render(<App />);
    await screen.findByRole("button", { name: /connect to spotify/i });
    await user.click(screen.getByRole("button", { name: "Settings" }));
    seen.push(placedRect(settings()));

    expect(seen).toEqual([OVER, OVER, OVER, OVER]);
    expect(panelRects.settings).toEqual(OVER);
  });

  it("with a record on Settings has the same size as with none", async () => {
    const user = userEvent.setup();
    backend({ turntable: cued });
    render(<App />);
    await screen.findByRole("heading", { name: /side a on the platter/i });

    await user.click(screen.getByRole("button", { name: "Settings" }));

    const settings = screen.getByRole("region", { name: "Settings" });
    expect(placedRect(settings)).toEqual({ x: 10, y: 20, w: 180, h: 275 });
    expect(settings.className.split(" ")).not.toContain("settings--over-shelf");
  });

  it("a record arriving while it is open, and leaving again, changes nothing: the panel and its keys are never mounted again", async () => {
    const user = userEvent.setup();
    const SIZE = { x: 10, y: 20, w: 180, h: 275 };
    backend();
    render(<App />);
    await screen.findByRole("heading", { name: /your shelf/i });
    await user.click(screen.getByRole("button", { name: "Settings" }));
    const settings = screen.getByRole("region", { name: "Settings" });
    const key = screen.getByRole("switch", { name: "CRT effect" });
    expect(placedRect(settings)).toEqual(SIZE);

    // a record arrives from outside while Settings is open, then goes again. The turntable asks for focus on its own
    // heading when its state changes, which a browser refuses under the inert device and jsdom does not, so what is
    // checked here is that nothing of Settings is mounted again (a remount is what would lose focus); that focus
    // stays is checked on the panel itself in SettingsView.test and TopBarContainer.test.
    for (const next of [cued, idle]) {
      await act(() => emit("turntable://state", next));
      expect(screen.getByRole("region", { name: "Settings" })).toBe(settings);
      expect(screen.getByRole("switch", { name: "CRT effect" })).toBe(key);
      expect(placedRect(settings)).toEqual(SIZE);
    }
  });

  it("the back of the sleeve and settings sit on their own rects", async () => {
    const user = userEvent.setup();
    backend({ turntable: cued });
    render(<App />);

    await user.click(await screen.findByRole("button", { name: "Open the back of the sleeve" }));
    const dialog = screen.getByRole("dialog", { name: "Back of the sleeve" });
    // the card is the panel rect less the 2 rows its hard shadow takes (G3 P4)
    expect(placedRect(dialog)).toEqual(sleeveCard);

    await user.click(within(dialog).getByRole("button", { name: "Close" }));
    await user.click(screen.getByRole("button", { name: "Settings" }));
    expect(placedRect(screen.getByRole("region", { name: "Settings" }))).toEqual(panelRects.settings);
  });
});

describe("settings in the App", () => {
  it("the settings panel in the App has a Window size key, disabled when the sizes cannot be read", async () => {
    const user = userEvent.setup();
    const { commands } = backend();
    render(<App />);

    await user.click(await screen.findByRole("button", { name: "Settings" }));

    const key = await screen.findByRole("button", { name: /^Window size \dx$/ });
    await waitFor(() => expect(commands).toContain("window_sizes"));
    expect(key).toHaveAttribute("aria-disabled", "true");
    expect(screen.getByRole("region", { name: "Settings" })).toBeInTheDocument();
  });
});

describe("only the sleeve back ends above the fader row, at row 234 at the latest, at 2x to 4x", () => {
  it.each([400, 600, 800])("at a window %s px wide", async (width) => {
    window.innerWidth = width;
    const user = userEvent.setup();
    backend({ turntable: cued });
    const { container } = render(<App />);
    await user.click(await screen.findByRole("button", { name: "Open the back of the sleeve" }));
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Close" }));
    await user.click(screen.getByRole("button", { name: "Settings" }));

    const boxes = [...container.querySelectorAll(".device__panel"), screen.getByRole("region", { name: "Settings" })].map(
      placedRect,
    );
    expect(boxes).toHaveLength(2);
    // the shelf panel and Settings are the two full-height boxes (row 295)
    expect(boxes.map((box) => box.y + box.h)).toEqual([295, 295]);
    expect(panelRects.sleeveBack.y + panelRects.sleeveBack.h).toBeLessThanOrEqual(234);
    for (const name of ["shelf", "history", "sleeve", "settings"] as const) {
      expect(panelRects[name].y + panelRects[name].h, name).toBe(295);
    }
  });
});

describe("the fader and the strip", () => {
  /** What a browser puts in the tab order (a slider is a div with a role and a tabindex). */
  const FOCUSABLE = 'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])';
  const reachable = (container: HTMLElement) =>
    [...container.querySelectorAll(FOCUSABLE)].filter((element) => !element.closest("[inert]"));

  it("the fader is inert under the crate, the open sleeve, the history and the gate, and Tab never reaches it (R3-7)", async () => {
    const user = userEvent.setup();
    backend();
    const { container } = render(<App />);
    await screen.findByRole("heading", { name: /your shelf/i });
    const checks = [] as { view: string; inert: boolean; tab: boolean }[];
    const see = (view: string) =>
      checks.push({
        view,
        inert: inertAncestor(slider()) !== null,
        tab: reachable(container).includes(slider()),
      });

    see("crate");
    await user.click(screen.getByRole("button", { name: "History" }));
    expect(await screen.findByRole("heading", { name: "Listening history" })).toBeVisible();
    see("history");
    await user.click(screen.getByRole("button", { name: "Back to the shelf" }));
    await user.click(await screen.findByRole("button", { name: /alpha/i }));
    await screen.findByRole("button", { name: "Put it on the turntable" });
    see("open sleeve");
    cleanup();
    backend({ loggedIn: false });
    const gate = render(<App />);
    await screen.findByRole("button", { name: /connect to spotify/i });
    checks.push({
      view: "gate",
      inert: inertAncestor(slider()) !== null,
      tab: reachable(gate.container).includes(slider()),
    });

    expect(checks).toEqual(["crate", "history", "open sleeve", "gate"].map((view) => ({ view, inert: true, tab: false })));
  });

  it("with a record on and no panel open the fader is operable again", async () => {
    const user = userEvent.setup();
    backend({ turntable: cued });
    const { container } = render(<App />);
    await screen.findByRole("heading", { name: /side a on the platter/i });

    expect(inertAncestor(slider())).toBeNull();
    expect(reachable(container)).toContain(slider());

    // and a record taken off puts the panel, and the inert fader, back
    await user.click(screen.getByRole("button", { name: "Settings" }));
    expect(inertAncestor(slider())).not.toBeNull();
  });

  it("are inert while settings is open and operable again when it closes", async () => {
    const user = userEvent.setup();
    backend({ turntable: cued });
    const { container } = render(<App />);
    await screen.findByRole("button", { name: "Open the back of the sleeve" });
    expect(inertAncestor(slider())).toBeNull();

    await user.click(screen.getByRole("button", { name: "Settings" }));

    expect(inertAncestor(slider())).not.toBeNull();
    expect(inertAncestor(strip(container))).not.toBeNull();

    await user.keyboard("{Escape}");

    expect(inertAncestor(slider())).toBeNull();
    expect(inertAncestor(strip(container))).toBeNull();
  });

  it("are inert while the sleeve is out and operable again when it is put back", async () => {
    const user = userEvent.setup();
    backend({ turntable: cued });
    const { container } = render(<App />);
    await user.click(await screen.findByRole("button", { name: "Open the back of the sleeve" }));
    const dialog = screen.getByRole("dialog", { name: "Back of the sleeve" });

    expect(inertAncestor(slider())).not.toBeNull();
    expect(inertAncestor(strip(container))).not.toBeNull();
    // the dialog itself stays operable
    expect(inertAncestor(dialog)).toBeNull();

    await user.click(within(dialog).getByRole("button", { name: "Close" }));

    expect(inertAncestor(slider())).toBeNull();
    expect(inertAncestor(strip(container))).toBeNull();
  });
});

describe("the sleeve out: the device is inert, the top bar and the dialog are not (G3 F5)", () => {
  it("keeps the top bar operable and lets Escape close the sleeve from BODY", async () => {
    const user = userEvent.setup();
    backend({ turntable: cued });
    const { container } = render(<App />);
    const open = await screen.findByRole("button", { name: "Open the back of the sleeve" });
    await user.click(open);

    expect(inertAncestor(container.querySelector(".display")!)).not.toBeNull();
    expect(inertAncestor(screen.getByRole("button", { name: "Settings" }))).toBeNull();
    expect(inertAncestor(screen.getByRole("dialog", { name: "Back of the sleeve" }))).toBeNull();

    (document.activeElement as HTMLElement).blur();
    await user.keyboard("{Escape}");

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(open).toHaveFocus();
    expect(inertAncestor(container.querySelector(".display")!)).toBeNull();
  });
});

describe("the strip is hidden and inert while a panel covers it", () => {
  it("while the shelf or the history is shown", async () => {
    const user = userEvent.setup();
    backend();
    const { container } = render(<App />);
    await screen.findByRole("heading", { name: /your shelf/i });

    expect(strip(container)).not.toBeVisible();
    expect(inertAncestor(strip(container))).not.toBeNull();

    await user.click(screen.getByRole("button", { name: "History" }));

    expect(await screen.findByRole("heading", { name: "Listening history" })).toBeVisible();
    expect(strip(container)).not.toBeVisible();
    expect(inertAncestor(strip(container))).not.toBeNull();
  });

  it("while the back of the sleeve is shown, and it is drawn and operable again when it closes", async () => {
    const user = userEvent.setup();
    backend({ turntable: cued });
    const { container } = render(<App />);
    await user.click(await screen.findByRole("button", { name: "Open the back of the sleeve" }));
    const dialog = screen.getByRole("dialog", { name: "Back of the sleeve" });

    expect(strip(container)).not.toBeVisible();
    expect(inertAncestor(strip(container))).not.toBeNull();

    await user.click(within(dialog).getByRole("button", { name: "Close" }));

    expect(strip(container)).toBeVisible();
    expect(inertAncestor(strip(container))).toBeNull();
  });

  it("not while a record is on the platter and nothing covers the strip", async () => {
    backend({ turntable: cued });
    const { container } = render(<App />);
    await screen.findByRole("heading", { name: /side a on the platter/i });

    expect(strip(container)).toBeVisible();
    expect(inertAncestor(strip(container))).toBeNull();
  });
});

describe("with Settings open nothing of the deck shows beside it", () => {
  const section = (container: HTMLElement) => container.querySelector("section.turntable")!;
  const openSettings = (user: ReturnType<typeof userEvent.setup>) =>
    user.click(screen.getByRole("button", { name: "Settings" }));

  it("the strip is hidden and still mounted while a record is on, and it is back when the panel closes", async () => {
    const user = userEvent.setup();
    backend({ turntable: cued });
    const { container } = render(<App />);
    await screen.findByRole("heading", { name: /side a on the platter/i });
    const before = strip(container);

    await openSettings(user);

    expect(strip(container)).toBe(before);
    expect(before).not.toBeVisible();
    expect(section(container)).toHaveAttribute("data-settings");

    await user.click(screen.getByRole("button", { name: "Close settings" }));

    expect(before).toBeVisible();
    expect(section(container)).not.toHaveAttribute("data-settings");
  });

  it("over the sleeve back: closing leaves its page and its question as they were", async () => {
    const user = userEvent.setup();
    const long = (label: string) =>
      Array.from({ length: 24 }, (_, n) => ({ title: `${label}${n + 1}`, duration_ms: 100_000 }));
    const twoLong = {
      ...sides,
      sides: ["A", "B"].map((label) => ({ label, disc: 1, blank: false, duration_ms: 2_400_000, tracks: long(label) })),
    };
    backend({ turntable: { ...cued, phase: "needle_up", track: 0, track_ms: 1_000, side_ms: 1_000 }, sides: twoLong });
    const { container } = render(<App />);
    await user.click(await screen.findByRole("button", { name: "Open the back of the sleeve" }));
    const dialog = screen.getByRole("dialog", { name: "Back of the sleeve" });
    await user.click(within(dialog).getByRole("button", { name: /^Side B/ }));
    await user.click(within(dialog).getByRole("button", { name: "Next page" }));
    const question = within(dialog).getByRole("group", { name: "Confirm the choice" });
    const page = within(dialog).getByText(/^Page 2 of \d+$/);

    await openSettings(user);

    expect(section(container)).toHaveAttribute("data-settings");
    expect(screen.getByRole("dialog", { name: "Back of the sleeve" })).toBe(dialog);

    await user.click(screen.getByRole("button", { name: "Close settings" }));

    expect(section(container)).not.toHaveAttribute("data-settings");
    expect(within(dialog).getByRole("group", { name: "Confirm the choice" })).toBe(question);
    expect(page).toHaveTextContent(/^Page 2 of \d+$/);
    expect(dialog).toContainElement(page);
    expect(strip(container)).not.toBeVisible();
  });
});

describe("no arm layer is drawn under a panel", () => {
  const ARM_LAYERS = ["arm", "arm-shadow", "arm-shadow-ink", "arm-base"];
  const layer = (container: HTMLElement, name: string) =>
    container.querySelector<HTMLElement>(`[data-layer="${name}"]`)!;

  it("while the shelf or the history is shown", async () => {
    const user = userEvent.setup();
    backend();
    const { container } = render(<App />);
    await screen.findByRole("heading", { name: /your shelf/i });

    for (const name of ARM_LAYERS) expect(layer(container, name), name).not.toBeVisible();

    await user.click(screen.getByRole("button", { name: "History" }));

    for (const name of ARM_LAYERS) expect(layer(container, name), name).not.toBeVisible();
  });

  it("while the back of the sleeve is shown, and they all return when it closes", async () => {
    const user = userEvent.setup();
    backend({ turntable: cued });
    const { container } = render(<App />);
    await screen.findByRole("heading", { name: /side a on the platter/i });
    for (const name of ARM_LAYERS) expect(layer(container, name), name).toBeVisible();

    await user.click(screen.getByRole("button", { name: "Open the back of the sleeve" }));
    for (const name of ARM_LAYERS) expect(layer(container, name), name).not.toBeVisible();

    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Close" }));
    for (const name of ARM_LAYERS) expect(layer(container, name), name).toBeVisible();
  });

  it("while the shelf shows again after Put back in the sleeve", async () => {
    const user = userEvent.setup();
    backend({ turntable: cued });
    const { container } = render(<App />);
    await user.click(await screen.findByRole("button", { name: "Put back in the sleeve" }));

    await screen.findByRole("heading", { name: /your shelf/i });
    for (const name of ARM_LAYERS) expect(layer(container, name), name).not.toBeVisible();
  });
});

describe("a retryable turntable error with an empty platter", () => {
  const turntableReads = (commands: string[]) => commands.filter((c) => c === "turntable_state").length;

  it("shows a visible, operable Try again in the shelf panel, which asks the turntable again", async () => {
    const user = userEvent.setup();
    const { commands, state } = backend({ turntable: "fails" });
    const { container } = render(<App />);
    const retry = await screen.findByRole("button", { name: "Try again" });

    expect(retry).toBeVisible();
    expect(container.querySelector(".device__panel")!.contains(retry)).toBe(true);
    expect(inertAncestor(retry)).toBeNull();
    expect(strip(container).contains(retry)).toBe(false);

    state.turntable = idle;
    const reads = turntableReads(commands);
    await user.click(retry);

    await screen.findByRole("heading", { name: /the platter is empty/i, hidden: true });
    expect(turntableReads(commands)).toBe(reads + 1);
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
  });

  it("shares one Try again with a shelf that failed too: the shelf's first, then the turntable's", async () => {
    const user = userEvent.setup();
    const { commands, state } = backend({ turntable: "fails", shelf: "fails" });
    render(<App />);
    const tryAgain = () => screen.getAllByRole("button", { name: "Try again" });
    await screen.findByRole("button", { name: "Try again" });
    expect(tryAgain()).toHaveLength(1);

    state.shelf = "ok";
    await user.click(tryAgain()[0]!);
    await screen.findByRole("button", { name: /open the sleeve of alpha/i });
    expect(tryAgain()).toHaveLength(1);
    const reads = turntableReads(commands);

    state.turntable = idle;
    await user.click(tryAgain()[0]!);
    await screen.findByRole("heading", { name: /the platter is empty/i, hidden: true });
    expect(turntableReads(commands)).toBe(reads + 1);
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
  });

  it("offers nothing to retry when the failure is final", async () => {
    backend({ turntable: "stuck" });
    render(<App />);

    expect(await screen.findByRole("alert")).toHaveTextContent("The turntable broke.");
    await screen.findByRole("heading", { name: /your shelf/i });

    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
  });
});

describe("focus lands on a visible, operable key", () => {
  it("after Put back in the sleeve it is on a key of the shelf, not the heading", async () => {
    const user = userEvent.setup();
    backend();
    const { container } = render(<App />);
    await user.click(await screen.findByRole("button", { name: /alpha/i }));
    await user.click(await screen.findByRole("button", { name: "Put it on the turntable" }));
    await user.click(await screen.findByRole("button", { name: "Put back in the sleeve" }));

    await screen.findByRole("heading", { name: /your shelf/i });
    await waitFor(() => expect(document.activeElement).not.toBe(document.body));
    const focused = document.activeElement as HTMLElement;

    expect(focused.tagName).toBe("BUTTON");
    expect(focused).toBeVisible();
    expect(container.querySelector(".device__panel")!.contains(focused)).toBe(true);
    expect(focused).not.toHaveAttribute("aria-disabled", "true");
    expect(screen.queryByRole("heading", { name: /the platter is empty/i })).not.toHaveFocus();
  });

  it("after Put back in the sleeve of a record that was there at launch it is on the shelf", async () => {
    const user = userEvent.setup();
    backend({ turntable: cued });
    const { container } = render(<App />);
    await screen.findByRole("heading", { name: /side a on the platter/i });

    await user.click(await screen.findByRole("button", { name: "Put back in the sleeve" }));

    await waitFor(() => expect(container.querySelector(".device__panel")!.contains(document.activeElement)).toBe(true));
    expect(document.activeElement).toBeVisible();
  });

  it("at launch it is on the first operable key of the shelf and not on BODY", async () => {
    backend();
    const { container } = render(<App />);

    await screen.findByRole("heading", { name: /your shelf/i });
    await waitFor(() => expect(document.activeElement).not.toBe(document.body));
    const focused = document.activeElement as HTMLElement;

    expect(focused.tagName).toBe("BUTTON");
    expect(focused).toBeVisible();
    expect(container.querySelector(".device__panel")!.contains(focused)).toBe(true);
  });

  it("at launch with nobody connected it is in the gate (its own heading takes it), not on BODY", async () => {
    backend({ loggedIn: false });
    const { container } = render(<App />);

    await screen.findByRole("button", { name: /connect to spotify/i });

    await waitFor(() => expect(container.querySelector(".device__panel")!.contains(document.activeElement)).toBe(true));
    expect(document.activeElement).toBeVisible();
  });

  it("at launch with a record on the platter it is on a key of the strip", async () => {
    backend({ turntable: cued });
    const { container } = render(<App />);
    await screen.findByRole("heading", { name: /side a on the platter/i });

    await waitFor(() => expect(strip(container).contains(document.activeElement)).toBe(true));
    expect(document.activeElement?.tagName).toBe("BUTTON");
  });

  it("at launch it leaves focus alone when the listener has already moved it", async () => {
    backend();
    render(<App />);
    const settings = screen.getByRole("button", { name: "Settings" });
    settings.focus();

    await screen.findByRole("heading", { name: /your shelf/i });
    await act(() => emit("turntable://state", idle));

    expect(settings).toHaveFocus();
  });
});


// R3-6: a trip starts on the shelf and an eject ends on it, with the crate on the album of the platter whatever it was
// left on, the open sleeve and the history closed. These run under reduced motion, so each trip is its final state.
describe("the crate follows the platter (R3-6)", () => {
  const albums = [
    { id: "a1", title: "Alpha", artists: ["First Artist"], total_tracks: 3, image_url: null },
    { id: "b2", title: "Bravo", artists: ["Solo"], total_tracks: 5, image_url: null },
    { id: "c3", title: "Charlie", artists: ["Third"], total_tracks: 7, image_url: null },
  ];
  const onPlatter = (albumId: string) => snapshot({ phase: "cued", album_id: albumId, track: null, track_ms: null, side_ms: null });
  const crateCover = (container: HTMLElement) => container.querySelector<HTMLElement>(".crate__cover")?.getAttribute("aria-label") ?? null;
  const openSleeve = (container: HTMLElement) => container.querySelector(".sleeve");

  it("from the open sleeve: Put it on the turntable closes the sleeve and the crate shows that album, not the one it was left on", async () => {
    const user = userEvent.setup();
    backend({ albums });
    const { container } = render(<App />);
    await screen.findByRole("button", { name: /open the sleeve of alpha/i });
    await user.click(screen.getByRole("button", { name: "Next album" }));
    await user.click(screen.getByRole("button", { name: "Next album" }));
    expect(crateCover(container)).toBe("Open the sleeve of Charlie");
    await user.click(screen.getByRole("button", { name: "Open the sleeve of Charlie" }));
    await user.click(await screen.findByRole("button", { name: "Put it on the turntable" }));

    await screen.findByRole("heading", { name: /side a on the platter/i });
    expect(openSleeve(container)).toBeNull();
    expect(crateCover(container)).toBe("Open the sleeve of Charlie");
  });

  it("after flipping elsewhere: a record that arrives for another album brings the crate to it", async () => {
    const user = userEvent.setup();
    backend({ albums });
    const { container } = render(<App />);
    await screen.findByRole("button", { name: /open the sleeve of alpha/i });
    await user.click(screen.getByRole("button", { name: "Next album" }));
    expect(crateCover(container)).toBe("Open the sleeve of Bravo");

    await act(() => emit("turntable://state", onPlatter("c3")));
    await screen.findByRole("heading", { name: /side a on the platter/i });

    expect(crateCover(container)).toBe("Open the sleeve of Charlie");
  });

  it("from the history: a record on the platter closes the history for good, and the eject ends on the shelf, not the history", async () => {
    const user = userEvent.setup();
    backend({ albums });
    const { container } = render(<App />);
    await user.click(await screen.findByRole("button", { name: "History" }));
    expect(await screen.findByRole("heading", { name: "Listening history" })).toBeVisible();

    await act(() => emit("turntable://state", onPlatter("b2")));
    await screen.findByRole("heading", { name: /side a on the platter/i });
    expect(screen.queryByRole("heading", { name: "Listening history" })).toBeNull();
    expect(crateCover(container)).toBe("Open the sleeve of Bravo");

    await act(() => emit("turntable://state", idle));
    await screen.findByRole("heading", { name: /the platter is empty/i, hidden: true });

    expect(await screen.findByRole("heading", { name: /your shelf/i })).toBeVisible();
    expect(screen.queryByRole("heading", { name: "Listening history" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Back to the shelf" })).toBeNull();
    expect(crateCover(container)).toBe("Open the sleeve of Bravo");
  });

  it("the flag of the history is cleared when a record arrives, and that moves no focus", async () => {
    const user = userEvent.setup();
    backend({ albums });
    render(<App />);
    await user.click(await screen.findByRole("button", { name: "History" }));
    const back = await screen.findByRole("button", { name: "Back to the shelf" });
    back.focus();

    await act(() => emit("turntable://state", onPlatter("b2")));
    await screen.findByRole("heading", { name: /side a on the platter/i });

    // The reset did not go through `swap`, which would focus the History key in the hidden shelf.
    expect(screen.queryByRole("button", { name: "History" })).toBeNull();
    expect(document.activeElement?.closest(".device__panel")).toBeNull();
  });

  it("after a restart: the record is on the platter at launch and the crate ends on its album once the shelf arrives", async () => {
    backend({ albums, turntable: onPlatter("c3") });
    const { container } = render(<App />);
    await screen.findByRole("heading", { name: /side a on the platter/i });

    await waitFor(() => expect(crateCover(container)).toBe("Open the sleeve of Charlie"));
    expect(openSleeve(container)).toBeNull();
  });

  it("a shelf that arrives late resolves the kept album", async () => {
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    backend({ albums, turntable: onPlatter("b2"), held });
    const { container } = render(<App />);
    await screen.findByRole("heading", { name: /side a on the platter/i });
    expect(crateCover(container)).toBeNull();

    release();

    await waitFor(() => expect(crateCover(container)).toBe("Open the sleeve of Bravo"));
  });

  it("an album that is not on the shelf: the crate keeps what it had and does not gain the album", async () => {
    const user = userEvent.setup();
    backend({ albums });
    const { container } = render(<App />);
    await screen.findByRole("button", { name: /open the sleeve of alpha/i });
    await user.click(screen.getByRole("button", { name: "Next album" }));

    await act(() => emit("turntable://state", onPlatter("gone")));
    await screen.findByRole("heading", { name: /side a on the platter/i });
    await act(() => emit("turntable://state", idle));
    await screen.findByRole("heading", { name: /your shelf/i });

    expect(crateCover(container)).toBe("Open the sleeve of Bravo");
    expect(container.querySelector(".crate [aria-live]")).toHaveTextContent(/^Album 2 of 3: Bravo/);
  });

  it("with an empty shelf the message takes the place of the sleeve", async () => {
    backend({ albums: [], turntable: onPlatter("gone") });
    render(<App />);
    await screen.findByRole("heading", { name: /side a on the platter/i });

    await act(() => emit("turntable://state", idle));

    expect(await screen.findByText(/your shelf is empty/i)).toBeVisible();
  });

  it("if turntable.load fails the listener is on the crate with the album on show, and the error is in its place", async () => {
    const user = userEvent.setup();
    const { state } = backend({ albums });
    const { container } = render(<App />);
    await user.click(await screen.findByRole("button", { name: /open the sleeve of alpha/i }));
    state.load = "fails";

    await user.click(await screen.findByRole("button", { name: "Put it on the turntable" }));

    // The refused load leaves the platter empty, with the problem told in the display's second row.
    expect((await screen.findAllByText(/could not be reached/i)).length).toBeGreaterThan(0);
    expect(crateCover(container)).toBe("Open the sleeve of Alpha");
    expect(screen.getByRole("button", { name: "Open the sleeve of Alpha" })).toBeVisible();
    expect(openSleeve(container)).toBeNull();
    expect(container.querySelector(".device__panel")!.closest("[hidden]")).toBeNull();
  });

  it("focus is on the cover key of the crate when the eject ends, never on body or an inert key", async () => {
    backend({ albums, turntable: onPlatter("b2") });
    const { container } = render(<App />);
    await screen.findByRole("heading", { name: /side a on the platter/i });

    await act(() => emit("turntable://state", idle));

    await waitFor(() => expect(document.activeElement).not.toBe(document.body));
    const focused = document.activeElement as HTMLElement;
    expect(focused).toHaveAccessibleName("Open the sleeve of Bravo");
    expect(focused).toBeVisible();
    expect(focused.closest("[inert]")).toBeNull();
    expect(container.querySelector(".device__panel")!.contains(focused)).toBe(true);
  });
});
