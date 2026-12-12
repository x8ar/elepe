import { emit } from "@tauri-apps/api/event";
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { App } from "./App";
import type { TurntableSnapshot } from "./ipc/bindings/TurntableSnapshot";
import { panelRects, type Rect } from "./features/turntable/scene/layout";
import { reduceMotion, restoreMotion, sides, snapshot } from "./features/turntable/testFixtures";

// The panels (G3 F1, F13, F16): each sits on its own rect and ends above the
// fader row, the fader and the strip stay operable under the shelf and history
// and are inert only under a modal, and focus lands on a visible key.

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
  turntable: TurntableSnapshot | "fails";
  loggedIn: boolean;
}

/** A backend with one album; the turntable can be steered, or made to fail so that the strip holds Try again. */
function backend(options: Partial<Backend> = {}) {
  const state: Backend = { turntable: idle, loggedIn: true, ...options };
  const commands: string[] = [];
  mockIPC(
    (command) => {
      if (command.startsWith("plugin:event|")) return undefined;
      commands.push(command);
      switch (command) {
        case "auth_status":
          return state.loggedIn ? { state: "logged_in", account: null } : { state: "logged_out" };
        case "shelf_list":
        case "shelf_sync":
          return state.loggedIn ? { state: "ready", albums: [album], stale: false } : { state: "logged_out" };
        case "album_sides":
          return sides;
        case "history_recent":
        case "history_albums":
          return [];
        case "volume_get":
          return { state: "level", percent: 50 };
        case "turntable_state":
          if (state.turntable === "fails") {
            throw { code: "NETWORK", message: "Spotify could not be reached.", retryable: true };
          }
          return state.turntable;
        case "turntable_load":
          state.turntable = cued;
          return cued;
        case "turntable_eject":
          state.turntable = idle;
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
    expect(await screen.findByRole("button", { name: "Put on the turntable" })).toBeVisible();
    expect(placedRect(panel)).toEqual(panelRects.sleeve);
  });

  it("the gate is on the same rect as the shelf", async () => {
    backend({ loggedIn: false });
    const { container } = render(<App />);
    await screen.findByRole("button", { name: /connect to spotify/i });

    expect(placedRect(container.querySelector(".device__panel")!)).toEqual(panelRects.shelf);
  });

  it("the back of the sleeve and settings sit on their own rects", async () => {
    const user = userEvent.setup();
    backend({ turntable: cued });
    render(<App />);

    await user.click(await screen.findByRole("button", { name: "Open the back of the sleeve" }));
    const dialog = screen.getByRole("dialog", { name: "Back of the sleeve" });
    expect(placedRect(dialog)).toEqual(panelRects.sleeveBack);

    await user.click(within(dialog).getByRole("button", { name: "Close" }));
    await user.click(screen.getByRole("button", { name: "Settings" }));
    expect(placedRect(screen.getByRole("region", { name: "Settings" }))).toEqual(panelRects.settings);
  });
});

describe("no panel rect ends past art y 234 at 2x to 4x", () => {
  it.each([400, 600, 800])("at a window %s px wide", async (width) => {
    window.innerWidth = width;
    const user = userEvent.setup();
    backend({ turntable: cued });
    const { container } = render(<App />);
    await user.click(await screen.findByRole("button", { name: "Open the back of the sleeve" }));
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Close" }));
    await user.click(screen.getByRole("button", { name: "Settings" }));

    const boxes = [
      ...container.querySelectorAll(".device__panel"),
      screen.getByRole("region", { name: "Settings" }),
    ].map(placedRect);
    expect(boxes).toHaveLength(2);
    for (const box of boxes) expect(box.y + box.h).toBeLessThanOrEqual(234);
    for (const [name, rect] of Object.entries(panelRects)) {
      expect(rect.y + rect.h, name).toBeLessThanOrEqual(234);
    }
  });
});

describe("the fader and the strip", () => {
  it("stay operable under the shelf and history panels", async () => {
    const user = userEvent.setup();
    backend({ turntable: "fails" });
    const { container } = render(<App />);
    await screen.findByRole("heading", { name: /your shelf/i });
    const retry = await screen.findByRole("button", { name: "Try again", hidden: true });

    expect(retry.closest(".turntable__actions")).toBe(strip(container));
    expect(inertAncestor(retry)).toBeNull();
    expect(inertAncestor(slider())).toBeNull();
    expect(inertAncestor(strip(container))).toBeNull();

    await user.click(screen.getByRole("button", { name: "History" }));

    expect(await screen.findByRole("heading", { name: "Listening history" })).toBeVisible();
    expect(inertAncestor(retry)).toBeNull();
    expect(inertAncestor(slider())).toBeNull();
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

describe("focus lands on a visible, operable key", () => {
  it("after Put back in the sleeve it is on a key of the shelf, not the heading", async () => {
    const user = userEvent.setup();
    backend();
    const { container } = render(<App />);
    await user.click(await screen.findByRole("button", { name: /alpha/i }));
    await user.click(await screen.findByRole("button", { name: "Put on the turntable" }));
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
