import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { App } from "./App";
import { reduceMotion, restoreMotion, sides, snapshot } from "./features/turntable/testFixtures";
import type { TurntableSnapshot } from "./ipc/bindings/TurntableSnapshot";

// Escape closes one layer at a time. Settings is the top one: while it is open it is the only one
// that acts, wherever focus is, and a held key never goes on to what was under it.

const idle = snapshot({ phase: "idle", album_id: null, side: null, track: null, track_ms: null, side_ms: null });
const cued = snapshot({ phase: "cued", track: null, track_ms: null, side_ms: null });
const needleUp = snapshot({ phase: "needle_up", track: 0, track_ms: 1_000, side_ms: 1_000 });
const album = { id: "a1", title: "Alpha", artists: ["First Artist"], total_tracks: 3, image_url: null };

/** Two playable sides, so that asking for side B asks a question. */
const playable = {
  ...sides,
  sides: ["A", "B"].map((label) => ({
    label,
    disc: 1,
    blank: false,
    duration_ms: 300_000,
    tracks: [{ title: `${label} one`, duration_ms: 300_000 }],
  })),
};

function backend(turntable: TurntableSnapshot) {
  mockIPC(
    (command) => {
      if (command.startsWith("plugin:event|")) return undefined;
      switch (command) {
        case "auth_status":
          return { state: "logged_in", account: null };
        case "shelf_list":
        case "shelf_sync":
          return { state: "ready", albums: [album], stale: false, problem: null };
        case "album_sides":
          return playable;
        case "history_recent":
        case "history_albums":
          return [];
        case "volume_get":
          return { state: "level", percent: 50 };
        case "turntable_state":
          return turntable;
        default:
          throw new Error(`unexpected command ${command}`);
      }
    },
    { shouldMockEvents: true },
  );
}

beforeEach(() => reduceMotion());

afterEach(() => {
  cleanup();
  clearMocks();
  restoreMotion();
});

type User = ReturnType<typeof userEvent.setup>;

/**
 * Starts on reduced motion and returns the switch that turns motion on. It is turned on only once the record
 * is on the platter: with motion from launch, the load would still be running (the frame loop does not turn
 * here) and the sleeve in the bay would not answer.
 */
function switchableMotion(): () => void {
  let reduced = true;
  const listeners = new Set<() => void>();
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    writable: true,
    value: (query: string) => ({
      get matches() {
        return reduced && query.includes("prefers-reduced-motion");
      },
      media: query,
      addEventListener: (_type: string, listener: () => void) => listeners.add(listener),
      removeEventListener: (_type: string, listener: () => void) => listeners.delete(listener),
    }),
  });
  return () =>
    act(() => {
      reduced = false;
      [...listeners].forEach((listener) => listener());
    });
}

const settingsButton = () => screen.getByRole("button", { name: "Settings" });
const panel = () => screen.queryByRole("region", { name: "Settings" });
const sleeveBack = () => screen.queryByRole("dialog", { name: "Back of the sleeve" });
const question = () => screen.queryByRole("group", { name: "Confirm the choice" });
const shelfSleeve = () => screen.queryByRole("button", { name: "Put it on the turntable" });

async function openSleeveBack(user: User, turntable: TurntableSnapshot = cued) {
  backend(turntable);
  render(<App />);
  await user.click(await screen.findByRole("button", { name: "Open the back of the sleeve" }));
  await screen.findByRole("dialog", { name: "Back of the sleeve" });
}

async function askForSideB(user: User) {
  await openSleeveBack(user, needleUp);
  await user.click(within(sleeveBack()!).getByRole("button", { name: /^Side B/ }));
  expect(question()).toBeInTheDocument();
}

async function openShelfSleeve(user: User) {
  backend(idle);
  render(<App />);
  await user.click(await screen.findByRole("button", { name: /alpha/i }));
  await screen.findByRole("button", { name: "Put it on the turntable" });
}

/** Where focus can be while Settings is open. */
const PLACES: [string, () => void][] = [
  ["in Settings", () => screen.getByRole("switch", { name: "CRT effect" }).focus()],
  ["on the top bar", () => screen.getByRole("button", { name: "Always on top" }).focus()],
  ["on the body", () => (document.activeElement as HTMLElement).blur()],
];

interface Row {
  name: string;
  arrange: (user: User) => Promise<void>;
  /** What must be true after the first press, with Settings gone: nothing under it moved. */
  untouched: () => void;
  /** What the second press does to what was under Settings. */
  second: () => void;
}

const ROWS: Row[] = [
  {
    name: "the sleeve back at rest",
    arrange: (user) => openSleeveBack(user),
    untouched: () => {
      expect(sleeveBack()).toBeInTheDocument();
      expect(sleeveBack()).not.toHaveAttribute("data-moving");
    },
    second: () => expect(sleeveBack()).not.toBeInTheDocument(),
  },
  {
    name: "the moving sleeve",
    // The frame loop of these suites does not turn, so with motion on the sleeve stays on its way.
    arrange: async (user) => {
      const turnMotionOn = switchableMotion();
      backend(cued);
      render(<App />);
      const bay = await screen.findByRole("button", { name: "Open the back of the sleeve" });
      turnMotionOn();
      await user.click(bay);
      expect(sleeveBack()).toHaveAttribute("data-moving", "true");
    },
    untouched: () => {
      expect(sleeveBack()).toHaveAttribute("data-moving", "true");
      expect(document.querySelector(".sleeve-flap")).toBeInTheDocument();
    },
    second: () => expect(sleeveBack()).not.toBeInTheDocument(),
  },
  {
    name: "a question asked on the sleeve back",
    arrange: askForSideB,
    untouched: () => {
      expect(question()).toBeInTheDocument();
      expect(screen.getByRole("list", { name: "Tracks on side B" })).toBeInTheDocument();
    },
    second: () => {
      expect(question()).not.toBeInTheDocument();
      expect(sleeveBack()).toBeInTheDocument();
    },
  },
  {
    name: "the shelf's open sleeve",
    arrange: openShelfSleeve,
    untouched: () => expect(shelfSleeve()).toBeInTheDocument(),
    second: () => expect(shelfSleeve()).not.toBeInTheDocument(),
  },
];

describe.each(ROWS)("Escape with Settings over $name", ({ arrange, untouched, second }) => {
  it.each(PLACES)("with focus %s: the first press closes only Settings, the second acts below", async (_where, place) => {
    const user = userEvent.setup();
    await arrange(user);
    await user.click(settingsButton());
    place();

    await user.keyboard("{Escape}");

    expect(panel()).not.toBeInTheDocument();
    expect(settingsButton()).toHaveFocus();
    untouched();

    await user.keyboard("{Escape}");

    second();
  });

  it.each(PLACES)("held down with focus %s: it closes only Settings, and the repeats act on nothing", async (_where, place) => {
    const user = userEvent.setup();
    await arrange(user);
    await user.click(settingsButton());
    place();

    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    for (let repeat = 0; repeat < 3; repeat++) {
      fireEvent.keyDown(document.activeElement!, { key: "Escape", repeat: true });
    }

    expect(panel()).not.toBeInTheDocument();
    untouched();
  });
});

describe("Escape with Settings alone", () => {
  it.each(PLACES)("with focus %s: closes it, and a second press does nothing", async (_where, place) => {
    const user = userEvent.setup();
    backend(cued);
    render(<App />);
    await screen.findByRole("heading", { name: /side a on the platter/i });
    await user.click(settingsButton());
    place();

    await user.keyboard("{Escape}");

    expect(panel()).not.toBeInTheDocument();
    expect(settingsButton()).toHaveFocus();

    await user.keyboard("{Escape}");

    expect(panel()).not.toBeInTheDocument();
    expect(settingsButton()).toHaveFocus();
  });
});

describe("a repeat of a held Escape, with no press of its own", () => {
  const repeatOn = (target: Element) => fireEvent.keyDown(target, { key: "Escape", repeat: true });

  it("leaves Settings open and acts on nothing under it", async () => {
    const user = userEvent.setup();
    await openSleeveBack(user);
    await user.click(settingsButton());

    repeatOn(document.body);

    expect(panel()).toBeInTheDocument();
    expect(sleeveBack()).toBeInTheDocument();
  });

  it("does not close the sleeve back, from inside it or from the body", async () => {
    const user = userEvent.setup();
    await openSleeveBack(user);

    repeatOn(sleeveBack()!);
    repeatOn(document.body);

    expect(sleeveBack()).toBeInTheDocument();
  });

  it("does not cancel a question", async () => {
    const user = userEvent.setup();
    await askForSideB(user);

    repeatOn(document.activeElement!);
    repeatOn(document.body);

    expect(question()).toBeInTheDocument();
    expect(sleeveBack()).toBeInTheDocument();
  });

  it("does not close the shelf's open sleeve", async () => {
    const user = userEvent.setup();
    await openShelfSleeve(user);

    repeatOn(document.body);

    expect(shelfSleeve()).toBeInTheDocument();
  });
});
