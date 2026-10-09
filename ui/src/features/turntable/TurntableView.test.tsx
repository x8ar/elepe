import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { describeFault, type FaultCode, type TurntableViewState } from "./turntableState";
import { sides, snapshot, twoSides } from "./testFixtures";
import { TurntableView } from "./TurntableView";

type RecordState = Extract<TurntableViewState, { kind: "record" }>;

/** A record on the platter; `at` is 0, so `now` is the time since the snapshot arrived. */
const record = (over: Partial<RecordState> = {}): RecordState => ({
  kind: "record",
  snapshot: snapshot(),
  at: 0,
  sides,
  notice: null,
  ...over,
});

const cued = (over: Partial<RecordState> = {}) =>
  record({
    snapshot: snapshot({ phase: "cued", track: null, track_ms: null, side_ms: null }),
    ...over,
  });

const needleUp = (over: Partial<RecordState> = {}) =>
  record({
    snapshot: snapshot({ phase: "needle_up", track: 1, track_ms: 20_000, side_ms: 320_000 }),
    ...over,
  });

const runout = (hasNext: boolean) =>
  record({
    snapshot: snapshot({ phase: "runout", has_next_side: hasNext, track: 2 }),
    sides: twoSides,
  });

function setup(state: TurntableViewState, now = 0) {
  const handlers = {
    onDrop: vi.fn(),
    onLift: vi.fn(),
    onFlip: vi.fn(),
    onEject: vi.fn(),
    onRetry: vi.fn(),
  };
  const view = render(<TurntableView state={state} now={now} {...handlers} />);
  const again = (next: TurntableViewState, at = now) =>
    view.rerender(<TurntableView state={next} now={at} {...handlers} />);
  return { ...handlers, ...view, again };
}

describe("TurntableView without a record", () => {
  it("loading: says the turntable is being read and offers nothing", () => {
    setup({ kind: "loading" });

    expect(screen.getByRole("status")).toHaveTextContent(/checking the turntable/i);
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("idle: an empty platter with nothing playing", () => {
    setup({ kind: "idle", notice: null });

    expect(screen.getByRole("heading", { name: /platter is empty/i })).toBeInTheDocument();
    expect(screen.getByText(/nothing is playing/i)).toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("idle: tells the listener why a record could not be put on", () => {
    setup({ kind: "idle", notice: { message: "That side has no tracks.", retryable: false } });

    expect(screen.getByRole("alert")).toHaveTextContent("That side has no tracks.");
  });

  it("stopped: an alert that says to restart", () => {
    setup({ kind: "stopped", message: "The turntable has stopped." });

    expect(screen.getByRole("alert")).toHaveTextContent("The turntable has stopped.");
    expect(screen.getByText(/restart elepé/i)).toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("error: offers to try again only when that can help", async () => {
    const user = userEvent.setup();
    const retryable = setup({
      kind: "error",
      message: "Spotify could not be reached.",
      retryable: true,
    });

    expect(screen.getByRole("alert")).toHaveTextContent("Spotify could not be reached.");
    await user.click(screen.getByRole("button", { name: /try again/i }));
    expect(retryable.onRetry).toHaveBeenCalledTimes(1);

    retryable.unmount();
    setup({ kind: "error", message: "Fixed copy.", retryable: false });
    expect(screen.getByRole("alert")).toHaveTextContent("Fixed copy.");
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });
});

describe("TurntableView cued", () => {
  it("names the record and its side, and offers to drop the needle on the side facing up", async () => {
    const user = userEvent.setup();
    const { onDrop } = setup(cued());

    expect(screen.getByRole("heading", { name: /side a on the platter/i })).toBeInTheDocument();
    expect(screen.getByText("Alpha")).toBeInTheDocument();
    expect(screen.getByText(/first artist, second artist/i)).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: /side a/i })).toBeChecked();

    await user.click(screen.getByRole("button", { name: "Drop the needle" }));

    expect(onDrop).toHaveBeenCalledWith({ side: 0 });
  });

  it("shows a blank side as blank and does not let it be chosen", () => {
    setup(cued());

    const blank = screen.getByRole("radio", { name: /side b, blank/i });
    expect(blank).toBeDisabled();
    expect(blank).not.toBeChecked();
  });

  it("drops the needle on the side the listener chose", async () => {
    const user = userEvent.setup();
    const { onDrop } = setup(cued({ sides: twoSides }));

    await user.click(screen.getByRole("radio", { name: /side b/i }));
    await user.click(screen.getByRole("button", { name: "Drop the needle" }));

    expect(onDrop).toHaveBeenCalledTimes(1);
    expect(onDrop).toHaveBeenCalledWith({ side: 1 });
  });

  it("starts on the first playable side when the side facing up is blank", () => {
    const blankFirst = {
      ...twoSides,
      sides: [{ label: "A", disc: 1, blank: true, duration_ms: 0, tracks: [] }, twoSides.sides[1]!],
    };
    const state = cued({ sides: blankFirst });
    setup({ ...state, snapshot: { ...state.snapshot, side: 0 } });

    expect(screen.getByRole("radio", { name: /side b/i })).toBeChecked();
    expect(screen.getByRole("radio", { name: /side a, blank/i })).toBeDisabled();
  });

  it("still drops the needle when the sides are not known yet", async () => {
    const user = userEvent.setup();
    const { onDrop } = setup(cued({ sides: null }));

    expect(screen.queryByRole("radio")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Drop the needle" }));

    expect(onDrop).toHaveBeenCalledWith();
  });

  it("puts the record back in its sleeve", async () => {
    const user = userEvent.setup();
    const { onEject } = setup(cued());

    await user.click(screen.getByRole("button", { name: "Put back in the sleeve" }));

    expect(onEject).toHaveBeenCalledTimes(1);
  });
});

describe("TurntableView playing", () => {
  it("shows the side, the current track and the next one", () => {
    setup(record());

    expect(screen.getByRole("heading", { name: "Playing side A" })).toBeInTheDocument();
    const live = screen.getByText(/now playing/i).closest("[aria-live]");
    expect(live).toHaveAttribute("aria-live", "polite");
    expect(live).toHaveTextContent("Opening");
    expect(live).toHaveTextContent("Next: Middle");
  });

  it("says when the current track is the last on the side", () => {
    setup(record({ snapshot: snapshot({ track: 2 }) }));

    const live = screen.getByText(/now playing/i).closest("[aria-live]");
    expect(live).toHaveTextContent("Closing");
    expect(live).toHaveTextContent(/last track on this side/i);
  });

  it.each([
    { now: 0, time: "0:01", fraction: 1_000 / 900_000 },
    { now: 65_000, time: "1:06", fraction: 66_000 / 900_000 },
    { now: 10_000_000, time: "15:00", fraction: 1 },
  ])("measures progress across the whole side at $time", ({ now, time, fraction }) => {
    setup(record(), now);

    const progress = screen.getByRole("progressbar", { name: /side a progress/i });
    expect(Number(progress.getAttribute("value"))).toBeCloseTo(fraction, 5);
    expect(screen.getByText(`${time} of 15:00`)).toBeInTheDocument();
  });

  it("keeps the clock out of the live region so a tick is never announced", () => {
    setup(record(), 5_000);

    const live = screen.getByText(/now playing/i).closest("[aria-live]");
    expect(live).not.toHaveTextContent("0:06");
  });

  it("offers only to lift the needle: no skip control while playing", async () => {
    const user = userEvent.setup();
    const { onLift } = setup(record());

    expect(screen.getAllByRole("button")).toHaveLength(1);
    await user.click(screen.getByRole("button", { name: "Lift the needle" }));

    expect(onLift).toHaveBeenCalledTimes(1);
  });

  it("falls back to the side letter and no progress bar when the sides are unknown", () => {
    setup(record({ sides: null }));

    expect(screen.getByRole("heading", { name: "Playing side A" })).toBeInTheDocument();
    expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Lift the needle" })).toBeEnabled();
  });
});

describe("TurntableView with the needle up", () => {
  it("shows where the needle is and resumes without a target", async () => {
    const user = userEvent.setup();
    const { onDrop } = setup(needleUp());

    expect(screen.getByRole("heading", { name: "Needle up on side A" })).toBeInTheDocument();
    expect(screen.getByText(/5:20 of 15:00/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Resume" }));

    expect(onDrop).toHaveBeenCalledTimes(1);
    expect(onDrop).toHaveBeenCalledWith();
  });

  it("lists only the tracks of this side", () => {
    setup(needleUp({ sides: twoSides }));

    const list = screen.getByRole("list", { name: /tracks on side a/i });
    expect(
      within(list)
        .getAllByRole("button")
        .map((b) => b.textContent),
    ).toEqual([
      expect.stringContaining("Opening"),
      expect.stringContaining("Middle"),
      expect.stringContaining("Closing"),
    ]);
    expect(screen.queryByText("Flip side")).not.toBeInTheDocument();
  });

  it("does not skip on a single click: it only asks for confirmation", async () => {
    const user = userEvent.setup();
    const { onDrop } = setup(needleUp());

    await user.click(screen.getByRole("button", { name: /^closing/i }));

    expect(onDrop).not.toHaveBeenCalled();
    expect(screen.getByText(/jump to “closing”/i)).toBeInTheDocument();
  });

  it("moves focus to the confirmation text, and Tab reaches Confirm", async () => {
    const user = userEvent.setup();
    setup(needleUp());

    await user.click(screen.getByRole("button", { name: /^closing/i }));

    expect(screen.getByText(/jump to “closing”/i)).toHaveFocus();
    await user.tab();
    expect(screen.getByRole("button", { name: "Confirm" })).toHaveFocus();
  });

  it("does not skip when Enter is pressed on the track and again on the text", async () => {
    const user = userEvent.setup();
    const { onDrop } = setup(needleUp());

    screen.getByRole("button", { name: /^closing/i }).focus();
    await user.keyboard("{Enter}");
    await user.keyboard("{Enter}");

    expect(onDrop).not.toHaveBeenCalled();
  });

  it("confirms from the keyboard with Tab then Enter", async () => {
    const user = userEvent.setup();
    const { onDrop } = setup(needleUp());

    screen.getByRole("button", { name: /^closing/i }).focus();
    await user.keyboard("{Enter}");
    await user.tab();
    await user.keyboard("{Enter}");

    expect(onDrop).toHaveBeenCalledTimes(1);
    expect(onDrop).toHaveBeenCalledWith({ side: 0, track: 2 });
  });

  it("cancels with Escape and puts focus back on the track that was chosen", async () => {
    const user = userEvent.setup();
    const { onDrop } = setup(needleUp());

    await user.click(screen.getByRole("button", { name: /^middle/i }));
    await user.keyboard("{Escape}");

    expect(onDrop).not.toHaveBeenCalled();
    expect(screen.queryByText(/jump to/i)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^middle/i })).toHaveFocus();
  });

  it("cancels with the Cancel button", async () => {
    const user = userEvent.setup();
    const { onDrop } = setup(needleUp());

    await user.click(screen.getByRole("button", { name: /^closing/i }));
    await user.click(screen.getByRole("button", { name: "Cancel" }));

    expect(onDrop).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: "Confirm" })).not.toBeInTheDocument();
  });

  it("asks again for another track: the choice follows the latest track", async () => {
    const user = userEvent.setup();
    const { onDrop } = setup(needleUp());

    await user.click(screen.getByRole("button", { name: /^closing/i }));
    await user.click(screen.getByRole("button", { name: /^opening/i }));
    await user.click(screen.getByRole("button", { name: "Confirm" }));

    expect(onDrop).toHaveBeenCalledWith({ side: 0, track: 0 });
  });

  it("puts the record back in its sleeve", async () => {
    const user = userEvent.setup();
    const { onEject } = setup(needleUp());

    await user.click(screen.getByRole("button", { name: "Put back in the sleeve" }));

    expect(onEject).toHaveBeenCalledTimes(1);
  });
});

describe("TurntableView at the runout", () => {
  it("offers to flip the record when there is another side", async () => {
    const user = userEvent.setup();
    const { onFlip } = setup(runout(true));

    expect(screen.getByRole("heading", { name: "Side A has run out" })).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent(/nothing more will play/i);
    await user.click(screen.getByRole("button", { name: "Flip the record" }));

    expect(onFlip).toHaveBeenCalledTimes(1);
  });

  it("offers no flip after the last side, only to put the record back", async () => {
    const user = userEvent.setup();
    const { onEject } = setup(runout(false));

    expect(screen.getByText(/last side/i)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /flip/i })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Put back in the sleeve" }));

    expect(onEject).toHaveBeenCalledTimes(1);
  });
});

describe("TurntableView faults and notices", () => {
  const FAULTS: FaultCode[] = [
    "no_device",
    "premium_required",
    "logged_out",
    "rate_limited",
    "quota_exceeded",
    "unreachable",
    "unexpected",
  ];

  it.each(FAULTS)("%s: says what happened and what to do, with the right role", (fault) => {
    const copy = describeFault(fault);
    setup(cued({ snapshot: { ...cued().snapshot, fault } }));

    const notice = screen.getByRole(copy.urgent ? "alert" : "status");
    expect(notice).toHaveTextContent(copy.message);
    expect(notice).toHaveTextContent(copy.todo);
    expect(screen.queryByRole(copy.urgent ? "status" : "alert")).not.toBeInTheDocument();
  });

  it("keeps the controls of the phase next to a fault so the listener can try again", () => {
    setup(cued({ snapshot: { ...cued().snapshot, fault: "no_device" } }));

    expect(screen.getByRole("button", { name: "Drop the needle" })).toBeEnabled();
  });

  it("shows a fault while playing without hiding the progress", () => {
    setup(record({ snapshot: snapshot({ fault: "rate_limited" }) }));

    expect(screen.getByRole("status")).toHaveTextContent(describeFault("rate_limited").message);
    expect(screen.getByRole("progressbar")).toBeInTheDocument();
  });

  it("shows a refused action as an alert and keeps the record", () => {
    setup(cued({ notice: { message: "That side is blank.", retryable: false } }));

    expect(screen.getByRole("alert")).toHaveTextContent("That side is blank.");
    expect(screen.getByRole("button", { name: "Drop the needle" })).toBeInTheDocument();
  });
});

describe("TurntableView focus", () => {
  it("moves focus to the heading when the phase changes", () => {
    const { again } = setup(cued());
    expect(screen.getByRole("heading", { name: /side a on the platter/i })).not.toHaveFocus();

    again(record());

    expect(screen.getByRole("heading", { name: "Playing side A" })).toHaveFocus();
  });

  it("moves focus to the heading when the record goes back to the sleeve", () => {
    const { again } = setup(cued());

    again({ kind: "idle", notice: null });

    expect(screen.getByRole("heading", { name: /platter is empty/i })).toHaveFocus();
  });

  it("does not take focus when the first read finishes", () => {
    const { again } = setup({ kind: "loading" });

    again({ kind: "idle", notice: null });

    expect(screen.getByRole("heading", { name: /platter is empty/i })).not.toHaveFocus();
  });

  it("leaves focus alone on a new snapshot of the same phase", () => {
    const { again } = setup(record());
    const button = screen.getByRole("button", { name: "Lift the needle" });
    button.focus();

    again(record({ snapshot: snapshot({ track: 1 }), at: 5 }));

    expect(button).toHaveFocus();
  });
});

describe("TurntableView vocabulary", () => {
  const STATES: Record<string, TurntableViewState> = {
    loading: { kind: "loading" },
    idle: { kind: "idle", notice: null },
    stopped: { kind: "stopped", message: "Stopped." },
    cued: cued({ sides: twoSides }),
    playing: record(),
    needleUp: needleUp(),
    runout: runout(true),
    lastRunout: runout(false),
  };

  it.each(Object.keys(STATES))("%s never says playlist", (name) => {
    const { container } = setup(STATES[name]!);

    expect(container.textContent ?? "").not.toMatch(/playlist/i);
    expect((container.textContent ?? "").length).toBeGreaterThan(0);
  });
});
