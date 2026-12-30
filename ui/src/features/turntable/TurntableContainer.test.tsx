import { emit } from "@tauri-apps/api/event";
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import type { IpcError } from "../../ipc/bindings/IpcError";
import type { TurntableSnapshot } from "../../ipc/bindings/TurntableSnapshot";
import { reduceMotion, restoreMotion, sides, snapshot, twoSides } from "./testFixtures";
import { TurntableContainer } from "./TurntableContainer";
import { createTurntableStore } from "./turntableStore";

const idle = snapshot({
  phase: "idle",
  album_id: null,
  side: null,
  track: null,
  track_ms: null,
  side_ms: null,
});
const cued = snapshot({ phase: "cued", track: null, track_ms: null, side_ms: null });
const playing = snapshot();
const needleUp = snapshot({ phase: "needle_up", track: 1, track_ms: 20_000, side_ms: 320_000 });

type Handler = (command: string, payload: Record<string, unknown>) => unknown;

/**
 * Installs an IPC mock with events and records every turntable command (with its
 * payload). The fader's volume commands get a quiet answer and are not recorded:
 * they have their own suite (`TurntableContainer.volume.test.tsx`).
 */
function backend(handler: Handler) {
  const commands: { command: string; payload: Record<string, unknown> }[] = [];
  mockIPC(
    (command, payload) => {
      if (command.startsWith("plugin:event|")) return undefined;
      if (command.startsWith("volume_")) return { state: "level", percent: 50 };
      const args = (payload ?? {}) as Record<string, unknown>;
      commands.push({ command, payload: args });
      return handler(command, args);
    },
    { shouldMockEvents: true },
  );
  return commands;
}

/** A backend whose turntable is whatever `turntable.current` says. */
function turntableBackend(turntable: { current: TurntableSnapshot }) {
  return backend((command) => (command === "album_sides" ? twoSides : turntable.current));
}

/** Presses the sleeve in the bay: the sides and tracks are on the back of it. */
const openSleeve = async (user: ReturnType<typeof userEvent.setup>) =>
  user.click(await screen.findByRole("button", { name: "Open the back of the sleeve" }));

const names = (commands: { command: string }[]) => commands.map((c) => c.command);
const rejected = (error: IpcError) => Promise.reject(error);

beforeEach(reduceMotion);

afterEach(() => {
  // Unmount first: leaving the page unlistens, which needs the event mock.
  cleanup();
  clearMocks();
  restoreMotion();
  vi.useRealTimers();
});

describe("TurntableContainer", () => {
  it("reads the turntable once on start and plays nothing", async () => {
    const commands = turntableBackend({ current: idle });

    render(<TurntableContainer />);

    expect(await screen.findByRole("heading", { name: /platter is empty/i })).toBeInTheDocument();
    expect(names(commands)).toEqual(["turntable_state"]);
  });

  it("shows a record the backend pushes and names it from its sides", async () => {
    const commands = turntableBackend({ current: idle });
    render(<TurntableContainer />);
    await screen.findByRole("heading", { name: /platter is empty/i });

    await act(() => emit("turntable://state", cued));

    expect(
      await screen.findByRole("heading", { name: /side a on the platter/i }),
    ).toBeInTheDocument();
    expect(await screen.findByText(/^Alpha/)).toBeInTheDocument();
    expect(commands.filter((c) => c.command === "album_sides").map((c) => c.payload)).toEqual([
      { albumId: "a1" },
    ]);
  });

  it("asks the backend for the page of the album on the platter on Spotify", async () => {
    const user = userEvent.setup();
    const commands = turntableBackend({ current: cued });
    render(<TurntableContainer />);
    await openSleeve(user);

    await user.click(await screen.findByRole("button", { name: "Open Spotify" }));

    expect(commands.at(-1)).toEqual({ command: "spotify_album_open", payload: { albumId: twoSides.album_id } });
  });

  it("chooses a side from the cued record, then drops the needle on it", async () => {
    const user = userEvent.setup();
    const turntable = { current: cued };
    const commands = turntableBackend(turntable);
    render(<TurntableContainer />);
    await openSleeve(user);
    const sideB = await screen.findByRole("button", { name: /^side b/i });
    turntable.current = snapshot({
      phase: "cued",
      side: 1,
      track: null,
      track_ms: null,
      side_ms: null,
    });

    await user.click(sideB);

    expect(
      await screen.findByRole("heading", { name: /side b on the platter/i }),
    ).toBeInTheDocument();
    expect(commands.filter((c) => c.command === "turntable_choose_side")).toEqual([
      { command: "turntable_choose_side", payload: { side: 1 } },
    ]);
    expect(names(commands)).not.toContain("turntable_drop_needle");

    turntable.current = snapshot({ side: 1, track: 0 });
    await user.click(screen.getByRole("button", { name: "Drop the needle" }));

    expect(await screen.findByRole("heading", { name: "Playing side B" })).toBeInTheDocument();
    expect(commands.filter((c) => c.command === "turntable_drop_needle")).toEqual([
      { command: "turntable_drop_needle", payload: {} },
    ]);
  });

  it("cues a track of the cued record without dropping the needle", async () => {
    const user = userEvent.setup();
    const turntable = { current: cued };
    const commands = turntableBackend(turntable);
    render(<TurntableContainer />);
    await openSleeve(user);
    const closing = await screen.findByRole("button", { name: /^closing/i });
    turntable.current = snapshot({ phase: "cued", track: 2, track_ms: 0, side_ms: 600_000 });

    await user.click(closing);
    // The sleeve returns to the bay after a choice; the cued track shows when it is opened again.
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await openSleeve(user);

    await waitFor(() =>
      expect(screen.getByRole("button", { name: /^closing/i })).toHaveAttribute(
        "aria-current",
        "true",
      ),
    );
    expect(commands.filter((c) => c.command === "turntable_choose_track")).toEqual([
      { command: "turntable_choose_track", payload: { track: 2 } },
    ]);
    expect(names(commands)).not.toContain("turntable_drop_needle");
  });

  it("chooses a track with the needle up only after the confirmation, and sends the choice", async () => {
    const user = userEvent.setup();
    const turntable = { current: needleUp };
    const commands = turntableBackend(turntable);
    render(<TurntableContainer />);
    await openSleeve(user);
    await user.click(await screen.findByRole("button", { name: /^closing/i }));
    turntable.current = snapshot({ phase: "cued", track: 2, track_ms: 0, side_ms: 600_000 });
    expect(names(commands)).not.toContain("turntable_choose_track");

    // the question, then Cancel, then Confirm (R5-12)
    await user.tab();
    await user.tab();
    await user.keyboard("{Enter}");

    expect(
      await screen.findByRole("heading", { name: /side a on the platter/i }),
    ).toBeInTheDocument();
    expect(commands.filter((c) => c.command === "turntable_choose_track")).toEqual([
      { command: "turntable_choose_track", payload: { track: 2 } },
    ]);
    expect(names(commands)).not.toContain("turntable_drop_needle");
  });

  it("chooses a side with the needle up only after the confirmation", async () => {
    const user = userEvent.setup();
    const turntable = { current: needleUp };
    const commands = turntableBackend(turntable);
    render(<TurntableContainer />);
    await openSleeve(user);
    await user.click(await screen.findByRole("button", { name: /^side b/i }));
    expect(names(commands)).not.toContain("turntable_choose_side");
    turntable.current = snapshot({ phase: "cued", side: 1, track: null, track_ms: null });

    await user.click(screen.getByRole("button", { name: "Confirm" }));

    expect(
      await screen.findByRole("heading", { name: /side b on the platter/i }),
    ).toBeInTheDocument();
    expect(commands.filter((c) => c.command === "turntable_choose_side")).toEqual([
      { command: "turntable_choose_side", payload: { side: 1 } },
    ]);
    expect(names(commands)).not.toContain("turntable_drop_needle");
  });

  it("chooses a side at the runout at once", async () => {
    const user = userEvent.setup();
    const turntable = { current: snapshot({ phase: "runout", side: 1, has_next_side: false }) };
    const commands = turntableBackend(turntable);
    render(<TurntableContainer />);
    await openSleeve(user);
    const sideA = await screen.findByRole("button", { name: /^side a/i });
    turntable.current = snapshot({ phase: "cued", side: 0, track: null, track_ms: null });

    await user.click(sideA);

    expect(
      await screen.findByRole("heading", { name: /side a on the platter/i }),
    ).toBeInTheDocument();
    expect(commands.filter((c) => c.command === "turntable_choose_side")).toEqual([
      { command: "turntable_choose_side", payload: { side: 0 } },
    ]);
  });

  it("lifts the needle, flips and puts the record back through their commands", async () => {
    const user = userEvent.setup();
    const turntable = { current: playing };
    const commands = turntableBackend(turntable);
    render(<TurntableContainer />);

    turntable.current = needleUp;
    await user.click(await screen.findByRole("button", { name: "Lift the needle" }));
    turntable.current = snapshot({ phase: "runout", has_next_side: true });
    await act(() => emit("turntable://state", turntable.current));
    turntable.current = snapshot({
      phase: "cued",
      side: 1,
      track: null,
      track_ms: null,
      side_ms: null,
    });
    await user.click(await screen.findByRole("button", { name: "Flip: turn the record over" }));
    turntable.current = idle;
    await user.click(await screen.findByRole("button", { name: "Put back in the sleeve" }));

    expect(await screen.findByRole("heading", { name: /platter is empty/i })).toBeInTheDocument();
    expect(names(commands).filter((c) => c.startsWith("turntable_"))).toEqual([
      "turntable_state",
      "turntable_lift_needle",
      "turntable_flip",
      "turntable_eject",
    ]);
  });

  it("tells the listener when an action is refused and keeps the record", async () => {
    const user = userEvent.setup();
    backend((command) => {
      if (command === "album_sides") return sides;
      if (command === "turntable_drop_needle") {
        return rejected({
          code: "NOTHING_TO_PLAY",
          message: "That side is blank.",
          retryable: false,
        });
      }
      return cued;
    });
    render(<TurntableContainer />);

    await user.click(await screen.findByRole("button", { name: "Drop the needle" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("That side is blank.");
    expect(screen.getByRole("heading", { name: /side a on the platter/i })).toBeInTheDocument();
  });

  it("shows a first read that fails, with its Try again left to the shelf panel", async () => {
    backend(() => rejected({ code: "UNEXPECTED", message: "Something went wrong.", retryable: true }));
    render(<TurntableContainer />);

    expect(await screen.findByRole("alert")).toHaveTextContent("Something went wrong.");
    expect(screen.queryByRole("button", { name: /try again/i, hidden: true })).toBeNull();
  });

  it("shows a stopped turntable", async () => {
    backend(() =>
      rejected({
        code: "TURNTABLE_STOPPED",
        message: "The turntable has stopped.",
        retryable: false,
      }),
    );

    render(<TurntableContainer />);

    expect(await screen.findByRole("alert")).toHaveTextContent("The turntable has stopped.");
    expect(screen.getByRole("alert")).toHaveTextContent(/restart elepé/i);
  });
});

describe("TurntableContainer listening", () => {
  const storeWithSpy = () => {
    const store = createTurntableStore({
      state: () => Promise.resolve(idle),
      load: () => Promise.resolve(idle),
      dropNeedle: () => Promise.resolve(idle),
      chooseSide: () => Promise.resolve(idle),
      chooseTrack: () => Promise.resolve(idle),
      liftNeedle: () => Promise.resolve(idle),
      flip: () => Promise.resolve(idle),
      eject: () => Promise.resolve(idle),
      sides: () => Promise.resolve(sides),
    });
    return { store, receive: vi.spyOn(store, "receive") };
  };

  it("hands the backend's pushes to the store", async () => {
    backend(() => idle);
    const { store, receive } = storeWithSpy();
    render(<TurntableContainer store={store} />);
    await screen.findByRole("heading", { name: /platter is empty/i });

    await act(() => emit("turntable://state", cued));

    await waitFor(() => expect(receive).toHaveBeenCalledWith(cued));
  });

  it("stops listening when it goes away before the subscription exists", async () => {
    backend(() => idle);
    const { store, receive } = storeWithSpy();
    const { unmount } = render(<TurntableContainer store={store} />);

    unmount();
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    await emit("turntable://state", cued);

    expect(receive).not.toHaveBeenCalled();
  });

  it("stops listening once it is gone", async () => {
    backend(() => idle);
    const { store, receive } = storeWithSpy();
    const { unmount } = render(<TurntableContainer store={store} />);
    await screen.findByRole("heading", { name: /platter is empty/i });

    unmount();
    await emit("turntable://state", cued);

    expect(receive).not.toHaveBeenCalled();
  });
});

describe("TurntableContainer clock", () => {
  const FAKED = ["setInterval", "clearInterval", "performance"] as const;

  it("moves the side progress every second while playing and stops when the needle lifts", async () => {
    vi.useFakeTimers({ toFake: [...FAKED] });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const turntable = { current: playing };
    turntableBackend(turntable);
    render(<TurntableContainer />);
    await act(async () => {});
    await act(async () => {});
    expect(screen.getByText("0:01 of 15:00")).toBeInTheDocument();
    expect(vi.getTimerCount()).toBe(1);

    act(() => {
      vi.advanceTimersByTime(5_000);
    });
    expect(screen.getByText("0:06 of 15:00")).toBeInTheDocument();

    turntable.current = needleUp;
    await user.click(screen.getByRole("button", { name: "Lift the needle" }));
    await act(async () => {});

    expect(screen.getByRole("heading", { name: "Needle up on side A" })).toBeInTheDocument();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("does not tick for a cued record or an empty platter", async () => {
    vi.useFakeTimers({ toFake: [...FAKED] });
    const turntable = { current: cued };
    turntableBackend(turntable);
    render(<TurntableContainer />);
    await act(async () => {});
    await act(async () => {});
    expect(screen.getByRole("heading", { name: /side a on the platter/i })).toBeInTheDocument();
    expect(vi.getTimerCount()).toBe(0);

    await act(() => emit("turntable://state", idle));

    expect(screen.getByRole("heading", { name: /platter is empty/i })).toBeInTheDocument();
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("TurntableContainer plate counter", () => {
  const FAKED = ["setInterval", "clearInterval", "performance"] as const;
  const plateText = () => document.querySelector(".plate__text")?.textContent;

  it("moves the plate counter on one second after a second while a side plays", async () => {
    vi.useFakeTimers({ toFake: [...FAKED] });
    turntableBackend({ current: playing });
    render(<TurntableContainer />);
    await act(async () => {});
    await act(async () => {});
    expect(plateText()).toBe("0:01/15:00");

    act(() => {
      vi.advanceTimersByTime(1_000);
    });
    expect(plateText()).toBe("0:02/15:00");

    act(() => {
      vi.advanceTimersByTime(4_000);
    });
    expect(plateText()).toBe("0:06/15:00");
  });

  it("still ticks every second under reduced motion: a clock is information", async () => {
    reduceMotion();
    expect(window.matchMedia("(prefers-reduced-motion: reduce)").matches).toBe(true);
    vi.useFakeTimers({ toFake: [...FAKED] });
    turntableBackend({ current: playing });
    render(<TurntableContainer />);
    await act(async () => {});
    await act(async () => {});

    for (const expected of ["0:02/15:00", "0:03/15:00", "0:04/15:00"]) {
      act(() => {
        vi.advanceTimersByTime(1_000);
      });
      expect(plateText()).toBe(expected);
    }
  });

  it("shows the frozen position with the needle up and nothing for an empty platter", async () => {
    vi.useFakeTimers({ toFake: [...FAKED] });
    const turntable = { current: needleUp };
    turntableBackend(turntable);
    render(<TurntableContainer />);
    await act(async () => {});
    await act(async () => {});
    expect(plateText()).toBe("5:20/15:00");

    await act(() => emit("turntable://state", idle));

    expect(plateText()).toBe("");
  });

  it("changes no live region on a tick: nothing inside the plate has a role or a live region", async () => {
    vi.useFakeTimers({ toFake: [...FAKED] });
    turntableBackend({ current: playing });
    render(<TurntableContainer />);
    await act(async () => {});
    await act(async () => {});
    const live = () =>
      [...document.querySelectorAll('[role="status"], [role="alert"], [aria-live]')].map((el) => el.textContent);
    const before = live();

    act(() => {
      vi.advanceTimersByTime(3_000);
    });

    expect(live()).toEqual(before);
    expect(document.querySelector(".plate")).toHaveAttribute("aria-hidden", "true");
    expect(document.querySelectorAll(".plate [role], .plate [aria-live]")).toHaveLength(0);
  });
});

describe("TurntableContainer change of track", () => {
  it("says a new track once, in the same elements, and leaves the focus alone", async () => {
    turntableBackend({ current: playing });
    render(<TurntableContainer />);
    const lift = await screen.findByRole("button", { name: "Lift the needle" });
    const live = (await screen.findByText(/now playing/i)).closest("[aria-live]");
    const title = document.querySelector(".turntable__title");
    await waitFor(() => expect(live).toHaveTextContent("Now playing: Opening"));
    lift.focus();
    const regions = () =>
      [...document.querySelectorAll('[role="status"], [role="alert"], [aria-live]')].map((el) => el.textContent);
    const next = snapshot({ track: 1, track_ms: 0, side_ms: 300_000 });

    await act(() => emit("turntable://state", next));

    expect(screen.getByText(/now playing/i).closest("[aria-live]")).toBe(live);
    expect(live).toHaveTextContent("Now playing: Middle");
    expect(document.querySelector(".turntable__title")).toBe(title);
    expect(title).toHaveTextContent("Middle");
    expect(title).not.toHaveTextContent("Opening");
    const said = regions();

    await act(() => emit("turntable://state", { ...next, track_ms: 2_000, side_ms: 302_000 }));

    expect(regions()).toEqual(said);
    expect(document.activeElement).toBe(lift);
  });
});
