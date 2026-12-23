import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import {
  describeFault,
  type AlbumSidesView,
  type FaultCode,
  type TurntableViewState,
} from "./turntableState";
import { fourSides, reduceMotion, restoreMotion, sides, snapshot, twoSides } from "./testFixtures";
import { TurntableView } from "./TurntableView";

beforeEach(reduceMotion);
afterEach(restoreMotion);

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

const runout = (hasNext: boolean, on: AlbumSidesView = twoSides, side = 0) =>
  record({
    snapshot: snapshot({ phase: "runout", has_next_side: hasNext, side, track: 2 }),
    sides: on,
  });

/** Presses the sleeve in the bay: the sides and tracks are on the back of it. */
function openSleeve() {
  const bay = screen.queryByRole("button", { name: "Open the back of the sleeve" });
  if (bay) fireEvent.click(bay);
}

function setup(state: TurntableViewState, now = 0) {
  const handlers = {
    onDrop: vi.fn(),
    onChooseSide: vi.fn(),
    onChooseTrack: vi.fn(),
    onLift: vi.fn(),
    onFlip: vi.fn(),
    onEject: vi.fn(),
  };
  const view = render(<TurntableView state={state} now={now} {...handlers} />);
  const again = (next: TurntableViewState, at = now) =>
    view.rerender(<TurntableView state={next} now={at} {...handlers} />);
  return { ...handlers, ...view, again };
}

/** Like `setup`, with the back of the sleeve open (when the record has sides to show). */
function setupOpen(state: TurntableViewState, now = 0) {
  const result = setup(state, now);
  openSleeve();
  return result;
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
    expect(screen.getByText(/put a record on/i)).toBeInTheDocument();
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
    expect(screen.getByRole("alert")).toHaveTextContent(/restart elepé/i);
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("error: says what went wrong and keeps its keys out of the strip (Try again sits in the shelf panel)", () => {
    const retryable = setup({
      kind: "error",
      message: "Spotify could not be reached.",
      retryable: true,
    });

    expect(screen.getByRole("alert")).toHaveTextContent("Spotify could not be reached.");
    expect(screen.queryByRole("button", { name: /try again/i, hidden: true })).toBeNull();

    retryable.unmount();
    setup({ kind: "error", message: "Fixed copy.", retryable: false });
    expect(screen.getByRole("alert")).toHaveTextContent("Fixed copy.");
    expect(screen.queryByRole("button", { hidden: true })).not.toBeInTheDocument();
  });
});

describe("the strip under the shelf and history panels", () => {
  const strip = (container: HTMLElement) => container.querySelector<HTMLElement>(".turntable__actions")!;

  it.each([
    ["loading", { kind: "loading" }],
    ["idle", { kind: "idle", notice: null }],
    ["error", { kind: "error", message: "Spotify could not be reached.", retryable: true }],
    ["stopped", { kind: "stopped", message: "The turntable has stopped." }],
  ] as const)("is not drawn and is inert while the platter is empty (%s)", (_name, state) => {
    const { container } = setup(state);

    expect(strip(container)).not.toBeVisible();
    expect(strip(container)).toHaveAttribute("inert");
  });

  it("is drawn and operable once a record is on the platter, and not again when it goes back", () => {
    const view = setup({ kind: "idle", notice: null });
    view.again(cued());

    expect(strip(view.container)).toBeVisible();
    expect(strip(view.container)).not.toHaveAttribute("inert");

    view.again({ kind: "idle", notice: null });

    expect(strip(view.container)).not.toBeVisible();
    expect(strip(view.container)).toHaveAttribute("inert");
  });
});

describe("TurntableView cued", () => {
  it("names the record and its side, and offers to drop the needle", async () => {
    const user = userEvent.setup();
    const { onDrop } = setup(cued());

    expect(screen.getByRole("heading", { name: /side a on the platter/i })).toBeInTheDocument();
    expect(
      screen.getByRole("group", { name: "Alpha - First Artist, Second Artist" }),
    ).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Drop the needle" }));

    expect(onDrop).toHaveBeenCalledTimes(1);
    expect(onDrop).toHaveBeenCalledWith();
  });

  it("shows the sides grouped by disc, with the side on the platter as current", () => {
    setupOpen(cued({ sides: fourSides, snapshot: { ...cued().snapshot, side: 2 } }));

    const disc2 = screen.getByRole("group", { name: "Disc 2" });
    expect(within(disc2).getByRole("button", { name: /^side c/i })).toHaveAttribute(
      "aria-current",
      "true",
    );
    expect(within(disc2).getByRole("button", { name: /^side d/i })).not.toHaveAttribute(
      "aria-current",
    );
    expect(screen.getByRole("group", { name: "Disc 1" })).toBeInTheDocument();
    expect(screen.queryByRole("radio")).not.toBeInTheDocument();
  });

  it("shows a blank side as blank and does not let it be chosen", async () => {
    const user = userEvent.setup();
    const { onChooseSide } = setupOpen(cued());

    const blank = screen.getByRole("button", { name: /side b, blank/i });
    expect(blank).toBeDisabled();
    await user.click(blank);

    expect(onChooseSide).not.toHaveBeenCalled();
  });

  it("puts another side on the platter at once, with no confirmation and no drop", async () => {
    const user = userEvent.setup();
    const { onChooseSide, onChooseTrack, onDrop } = setupOpen(cued({ sides: twoSides }));

    await user.click(screen.getByRole("button", { name: /^side b/i }));

    expect(onChooseSide).toHaveBeenCalledTimes(1);
    expect(onChooseSide).toHaveBeenCalledWith(1);
    expect(onChooseTrack).not.toHaveBeenCalled();
    expect(onDrop).not.toHaveBeenCalled();
    expect(screen.queryByRole("group", { name: /confirm/i })).not.toBeInTheDocument();
  });

  it("lists the tracks of the side on the platter and cues the first one by default", () => {
    setupOpen(cued({ sides: twoSides }));

    const list = screen.getByRole("list", { name: "Tracks on side A" });
    expect(within(list).getAllByRole("button")).toHaveLength(3);
    expect(within(list).getByRole("button", { name: /^opening/i })).toHaveAttribute(
      "aria-current",
      "true",
    );
    expect(screen.queryByText("Flip side")).not.toBeInTheDocument();
  });

  it("marks the cued track as current and cues another at once when it is pressed", async () => {
    const user = userEvent.setup();
    const { onChooseTrack, onDrop } = setupOpen(
      cued({ snapshot: { ...cued().snapshot, track: 1, track_ms: 0, side_ms: 300_000 } }),
    );

    expect(screen.getByRole("button", { name: /^middle/i })).toHaveAttribute(
      "aria-current",
      "true",
    );
    expect(screen.getByRole("button", { name: /^opening/i })).not.toHaveAttribute("aria-current");
    await user.click(screen.getByRole("button", { name: /^closing/i }));

    expect(onChooseTrack).toHaveBeenCalledTimes(1);
    expect(onChooseTrack).toHaveBeenCalledWith(2);
    expect(onDrop).not.toHaveBeenCalled();
  });

  it("sends nothing for the arrow keys", async () => {
    const user = userEvent.setup();
    const { onChooseSide, onChooseTrack, onDrop } = setupOpen(cued({ sides: twoSides }));
    screen.getByRole("button", { name: /^side a/i }).focus();

    await user.keyboard("{ArrowRight}{ArrowDown}{ArrowUp}{ArrowLeft}");

    expect(onChooseSide).not.toHaveBeenCalled();
    expect(onChooseTrack).not.toHaveBeenCalled();
    expect(onDrop).not.toHaveBeenCalled();
  });

  it("still drops the needle when the sides are not known yet", async () => {
    const user = userEvent.setup();
    const { onDrop } = setupOpen(cued({ sides: null }));

    expect(screen.queryByRole("group", { name: /disc/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("list")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Drop the needle" }));

    expect(onDrop).toHaveBeenCalledTimes(1);
  });

  it("puts the record back in its sleeve", async () => {
    const user = userEvent.setup();
    const { onEject } = setup(cued());

    await user.click(screen.getByRole("button", { name: "Put back in the sleeve" }));

    expect(onEject).toHaveBeenCalledTimes(1);
  });
});

describe("TurntableView playing", () => {
  it("shows the side and announces the current track politely", () => {
    setup(record());

    expect(screen.getByRole("heading", { name: "Playing side A" })).toBeInTheDocument();
    const live = screen.getByText(/now playing/i).closest("[aria-live]");
    expect(live).toHaveAttribute("aria-live", "polite");
    expect(live).toHaveTextContent("Now playing: Opening");
  });

  it("announces the track the side has moved on to", () => {
    setup(record({ snapshot: snapshot({ track: 2 }) }));

    const live = screen.getByText(/now playing/i).closest("[aria-live]");
    expect(live).toHaveTextContent("Now playing: Closing");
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

  it("offers only to lift the needle: no skip control while playing, and the bay is withheld", async () => {
    const user = userEvent.setup();
    const { onLift } = setup(record());

    expect(screen.getAllByRole("button").map((button) => button.textContent || button.ariaLabel)).toEqual([
      "Lift the needle",
      "Open the back of the sleeve",
    ]);
    expect(screen.getByRole("button", { name: "Open the back of the sleeve" })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
    await user.click(screen.getByRole("button", { name: "Lift the needle" }));

    expect(onLift).toHaveBeenCalledTimes(1);
  });

  it("renders no chooser while playing: no sides and no tracks, even with the sides known", () => {
    setup(record({ sides: twoSides }));

    expect(screen.getByRole("button", { name: "Lift the needle" })).toBeInTheDocument();
    expect(screen.queryByRole("group", { name: /disc/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("list")).not.toBeInTheDocument();
    expect(screen.queryByText(/choose a/i)).not.toBeInTheDocument();
  });

  it("falls back to the side letter and no progress bar when the sides are unknown", () => {
    setup(record({ sides: null }));

    expect(screen.getByRole("heading", { name: "Playing side A" })).toBeInTheDocument();
    expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Lift the needle" })).toBeEnabled();
  });
});

describe("TurntableView with the needle up", () => {
  it("shows where the needle is and resumes", async () => {
    const user = userEvent.setup();
    const { onDrop } = setup(needleUp());

    expect(screen.getByRole("heading", { name: "Needle up on side A" })).toBeInTheDocument();
    expect(screen.getByText(/5:20 of 15:00/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Resume" }));

    expect(onDrop).toHaveBeenCalledTimes(1);
    expect(onDrop).toHaveBeenCalledWith();
  });

  it("lists only the tracks of this side, with the groove the needle left as current", () => {
    setupOpen(needleUp({ sides: twoSides }));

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
    expect(within(list).getByRole("button", { name: /^middle/i })).toHaveAttribute(
      "aria-current",
      "true",
    );
    expect(screen.queryByText("Flip side")).not.toBeInTheDocument();
  });

  it("offers the sides, with the side on the platter as current", () => {
    setupOpen(needleUp({ sides: twoSides }));

    expect(screen.getByRole("button", { name: /^side a/i })).toHaveAttribute(
      "aria-current",
      "true",
    );
    expect(screen.getByRole("button", { name: /^side b/i })).not.toHaveAttribute("aria-current");
  });

  describe("choosing a track", () => {
    it("does not choose on a single click: it only asks for confirmation", async () => {
      const user = userEvent.setup();
      const { onChooseTrack, onDrop } = setupOpen(needleUp());

      await user.click(screen.getByRole("button", { name: /^closing/i }));

      expect(onChooseTrack).not.toHaveBeenCalled();
      expect(onDrop).not.toHaveBeenCalled();
      expect(screen.getByText(/move the needle to “closing”/i)).toBeInTheDocument();
    });

    it("says in two rows that the place on the side is lost", async () => {
      const user = userEvent.setup();
      setupOpen(needleUp());

      await user.click(screen.getByRole("button", { name: /^closing/i }));

      const question = screen.getByText(/move the needle to “closing”/i).closest("p");
      expect(question).toHaveTextContent(/lose your place/i);
      expect(question?.children).toHaveLength(2);
    });

    it("the second row never names a side letter: it is the same row for a track and for a side", async () => {
      const user = userEvent.setup();
      setupOpen(needleUp({ sides: twoSides }));

      await user.click(screen.getByRole("button", { name: /^closing/i }));
      const rowsOfTrack = within(screen.getByRole("group", { name: "Confirm the choice" }))
        .getAllByRole("group")
        .map((row) => row.getAttribute("aria-label"));
      await user.click(screen.getByRole("button", { name: "Cancel" }));
      await user.click(screen.getByRole("button", { name: /^side b/i }));
      const rowsOfSide = within(screen.getByRole("group", { name: "Confirm the choice" }))
        .getAllByRole("group")
        .map((row) => row.getAttribute("aria-label"));

      expect(rowsOfTrack[1]).toBe("You lose your place.");
      expect(rowsOfSide[1]).toBe("You lose your place.");
      expect(rowsOfSide[1]).not.toMatch(/\bside\b/i);
      // row 1 keeps naming what is asked for
      expect(rowsOfTrack[0]).toBe("Move the needle to “Closing”?");
      expect(rowsOfSide[0]).toBe("Put side B on the platter?");
    });

    it("moves focus to the confirmation text, and Tab reaches Cancel, then Confirm (R5-12)", async () => {
      const user = userEvent.setup();
      setupOpen(needleUp());

      await user.click(screen.getByRole("button", { name: /^closing/i }));

      expect(screen.getByText(/move the needle to “closing”/i).closest("p")).toHaveFocus();
      await user.tab();
      expect(screen.getByRole("button", { name: "Cancel" })).toHaveFocus();
      await user.tab();
      expect(screen.getByRole("button", { name: "Confirm" })).toHaveFocus();
    });

    it("does not choose when Enter is pressed on the track and again on the text", async () => {
      const user = userEvent.setup();
      const { onChooseTrack } = setupOpen(needleUp());

      screen.getByRole("button", { name: /^closing/i }).focus();
      await user.keyboard("{Enter}");
      await user.keyboard("{Enter}");

      expect(onChooseTrack).not.toHaveBeenCalled();
    });

    it("confirms from the keyboard with Tab then Enter, and sends the choice, not a drop", async () => {
      const user = userEvent.setup();
      const { onChooseTrack, onChooseSide, onDrop } = setupOpen(needleUp());

      screen.getByRole("button", { name: /^closing/i }).focus();
      await user.keyboard("{Enter}");
      // the question, then Cancel, then Confirm (R5-12)
      await user.tab();
      await user.tab();
      await user.keyboard("{Enter}");

      expect(onChooseTrack).toHaveBeenCalledTimes(1);
      expect(onChooseTrack).toHaveBeenCalledWith(2);
      expect(onChooseSide).not.toHaveBeenCalled();
      expect(onDrop).not.toHaveBeenCalled();
    });

    it("cancels with Escape and puts focus back on the track that was chosen", async () => {
      const user = userEvent.setup();
      const { onChooseTrack } = setupOpen(needleUp());

      await user.click(screen.getByRole("button", { name: /^middle/i }));
      await user.keyboard("{Escape}");

      expect(onChooseTrack).not.toHaveBeenCalled();
      expect(screen.queryByText(/move the needle/i)).not.toBeInTheDocument();
      expect(screen.getByRole("button", { name: /^middle/i })).toHaveFocus();
    });

    it("cancels with the Cancel button", async () => {
      const user = userEvent.setup();
      const { onChooseTrack } = setupOpen(needleUp());

      await user.click(screen.getByRole("button", { name: /^closing/i }));
      await user.click(screen.getByRole("button", { name: "Cancel" }));

      expect(onChooseTrack).not.toHaveBeenCalled();
      expect(screen.queryByRole("button", { name: "Confirm" })).not.toBeInTheDocument();
    });

    it("asks again for another track: the choice follows the latest track", async () => {
      const user = userEvent.setup();
      const { onChooseTrack } = setupOpen(needleUp());

      await user.click(screen.getByRole("button", { name: /^closing/i }));
      await user.click(screen.getByRole("button", { name: /^opening/i }));
      await user.click(screen.getByRole("button", { name: "Confirm" }));

      expect(onChooseTrack).toHaveBeenCalledTimes(1);
      expect(onChooseTrack).toHaveBeenCalledWith(0);
    });
  });

  describe("choosing a side", () => {
    it("does not choose on a single click: it only asks for confirmation", async () => {
      const user = userEvent.setup();
      const { onChooseSide, onDrop } = setupOpen(needleUp({ sides: twoSides }));

      await user.click(screen.getByRole("button", { name: /^side b/i }));

      expect(onChooseSide).not.toHaveBeenCalled();
      expect(onDrop).not.toHaveBeenCalled();
      const question = screen.getByText(/put side b on the platter/i).closest("p");
      expect(question).toHaveTextContent(/lose your place/i);
    });

    it("moves focus to the question, and Tab then Enter sends the side, not a drop", async () => {
      const user = userEvent.setup();
      const { onChooseSide, onChooseTrack, onDrop } = setupOpen(needleUp({ sides: twoSides }));

      await user.click(screen.getByRole("button", { name: /^side b/i }));
      expect(screen.getByText(/put side b on the platter/i).closest("p")).toHaveFocus();
      await user.tab();
      expect(screen.getByRole("button", { name: "Cancel" })).toHaveFocus();
      await user.tab();
      expect(screen.getByRole("button", { name: "Confirm" })).toHaveFocus();
      await user.keyboard("{Enter}");

      expect(onChooseSide).toHaveBeenCalledTimes(1);
      expect(onChooseSide).toHaveBeenCalledWith(1);
      expect(onChooseTrack).not.toHaveBeenCalled();
      expect(onDrop).not.toHaveBeenCalled();
    });

    it("cancels with Escape and puts focus back on the side that was pressed", async () => {
      const user = userEvent.setup();
      const { onChooseSide } = setupOpen(needleUp({ sides: twoSides }));

      await user.click(screen.getByRole("button", { name: /^side b/i }));
      await user.keyboard("{Escape}");

      expect(onChooseSide).not.toHaveBeenCalled();
      expect(screen.queryByText(/put side b/i)).not.toBeInTheDocument();
      expect(screen.getByRole("button", { name: /^side b/i })).toHaveFocus();
    });

    it("asks as well when the side on the platter is chosen again", async () => {
      const user = userEvent.setup();
      const { onChooseSide } = setupOpen(needleUp({ sides: twoSides }));

      await user.click(screen.getByRole("button", { name: /^side a/i }));
      expect(onChooseSide).not.toHaveBeenCalled();
      await user.click(screen.getByRole("button", { name: "Confirm" }));

      expect(onChooseSide).toHaveBeenCalledWith(0);
    });

    it("keeps only the latest question when a track follows a side", async () => {
      const user = userEvent.setup();
      const { onChooseSide, onChooseTrack } = setupOpen(needleUp({ sides: twoSides }));

      // While a side is asked the list shows that side to read, so a track is asked after Cancel.
      await user.click(screen.getByRole("button", { name: /^side b/i }));
      expect(screen.queryByRole("button", { name: /^closing/i })).toBeNull();
      await user.click(screen.getByRole("button", { name: "Cancel" }));
      await user.click(screen.getByRole("button", { name: /^closing/i }));

      expect(screen.queryByText(/put side b/i)).not.toBeInTheDocument();
      expect(screen.getAllByRole("button", { name: "Confirm" })).toHaveLength(1);
      await user.click(screen.getByRole("button", { name: "Confirm" }));
      expect(onChooseTrack).toHaveBeenCalledWith(2);
      expect(onChooseSide).not.toHaveBeenCalled();
    });
  });

  it("sends nothing for the arrow keys", async () => {
    const user = userEvent.setup();
    const { onChooseSide, onChooseTrack, onDrop } = setupOpen(needleUp({ sides: twoSides }));
    screen.getByRole("button", { name: /^side a/i }).focus();

    await user.keyboard("{ArrowRight}{ArrowDown}{ArrowUp}{ArrowLeft}");

    expect(onChooseSide).not.toHaveBeenCalled();
    expect(onChooseTrack).not.toHaveBeenCalled();
    expect(onDrop).not.toHaveBeenCalled();
    expect(screen.queryByRole("group", { name: /confirm/i })).not.toBeInTheDocument();
  });

  it("offers only to resume or put the record back while the sides are not known", () => {
    setupOpen(needleUp({ sides: null }));

    expect(screen.getAllByRole("button").map((b) => b.getAttribute("aria-label"))).toEqual([
      "Resume",
      "Put back in the sleeve",
    ]);
  });

  it("puts the record back in its sleeve", async () => {
    const user = userEvent.setup();
    const { onEject } = setup(needleUp());

    await user.click(screen.getByRole("button", { name: "Put back in the sleeve" }));

    expect(onEject).toHaveBeenCalledTimes(1);
  });
});

describe("TurntableView at the runout", () => {
  it("makes turning the record over the first action when the next side is on the same disc", async () => {
    const user = userEvent.setup();
    const { onFlip } = setup(runout(true));

    expect(screen.getByRole("heading", { name: "Side A has run out" })).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent(/nothing more will play/i);
    await user.tab();
    expect(screen.getByRole("button", { name: "Flip: turn the record over" })).toHaveFocus();
    await user.keyboard("{Enter}");

    expect(onFlip).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("button", { name: /put on side/i })).not.toBeInTheDocument();
  });

  it("says to put on the first side of the next disc after the second side of a disc", async () => {
    const user = userEvent.setup();
    const { onFlip } = setup(runout(true, fourSides, 1));

    await user.tab();
    expect(screen.getByRole("button", { name: "Put on side C" })).toHaveFocus();
    await user.keyboard("{Enter}");

    expect(onFlip).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("button", { name: /turn the record over/i })).not.toBeInTheDocument();
  });

  it("lets the listener choose a side after the flip in the tab order, with no confirmation", async () => {
    const user = userEvent.setup();
    const { onChooseSide, onChooseTrack, onFlip } = setupOpen(runout(true, fourSides, 1));

    // The sleeve took the focus; its first stop is the first side.
    await user.tab();
    expect(screen.getByRole("button", { name: /^side a/i })).toHaveFocus();
    await user.keyboard("{Enter}");

    expect(onChooseSide).toHaveBeenCalledTimes(1);
    expect(onChooseSide).toHaveBeenCalledWith(0);
    expect(onChooseTrack).not.toHaveBeenCalled();
    expect(onFlip).not.toHaveBeenCalled();
    expect(screen.queryByRole("group", { name: /confirm/i })).not.toBeInTheDocument();
  });

  it("shows the sides by disc with the finished side as current, and no track list", () => {
    setupOpen(runout(true, fourSides, 1));

    expect(screen.getByRole("button", { name: /^side b/i })).toHaveAttribute(
      "aria-current",
      "true",
    );
    expect(screen.getByRole("group", { name: "Disc 2" })).toBeInTheDocument();
    expect(screen.queryByRole("list")).not.toBeInTheDocument();
  });

  it("after the last side offers only the sides and putting the record back", async () => {
    const user = userEvent.setup();
    const { onEject, onChooseSide } = setupOpen(runout(false, fourSides, 3));

    expect(screen.getByText(/last side/i)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /turn the record over|put on side/i })).toBeNull();
    await user.tab();
    expect(screen.getByRole("button", { name: /^side a/i })).toHaveFocus();
    await user.click(screen.getByRole("button", { name: /^side d/i }));
    await user.click(screen.getByRole("button", { name: "Put back in the sleeve" }));

    expect(onChooseSide).toHaveBeenCalledWith(3);
    expect(onEject).toHaveBeenCalledTimes(1);
  });

  it("names the flip from the side index when the sides are not known", () => {
    setupOpen(
      record({
        snapshot: snapshot({ phase: "runout", side: 1, has_next_side: true }),
        sides: null,
      }),
    );

    expect(screen.getByRole("button", { name: "Put on side C" })).toBeInTheDocument();
    expect(screen.queryByRole("group", { name: /disc/i })).not.toBeInTheDocument();
  });

  it("puts the record back in its sleeve", async () => {
    const user = userEvent.setup();
    const { onEject } = setup(runout(true));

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
    "pause_will_retry",
    "pause_given_up",
  ];

  it.each(FAULTS)("%s: says what happened and what to do, with the right role", (fault) => {
    const copy = describeFault(fault);
    setup(cued({ snapshot: { ...cued().snapshot, fault } }));

    const notice = screen.getByRole(copy.urgent ? "alert" : "status");
    expect(notice).toHaveTextContent(copy.explanation);
    expect(screen.queryByRole(copy.urgent ? "status" : "alert")).not.toBeInTheDocument();
  });

  it("keeps the controls of the phase next to a fault so the listener can try again", () => {
    setup(cued({ snapshot: { ...cued().snapshot, fault: "no_device" } }));

    expect(screen.getByRole("button", { name: "Drop the needle" })).toBeEnabled();
  });

  it("shows a fault while playing without hiding the progress", () => {
    setup(record({ snapshot: snapshot({ fault: "rate_limited" }) }));

    expect(screen.getByRole("status")).toHaveTextContent(describeFault("rate_limited").explanation);
    expect(screen.getByRole("progressbar")).toBeInTheDocument();
  });

  const rows = (container: HTMLElement) =>
    [".turntable__title", ".turntable__line"].map((row) => container.querySelector(row));

  const PAUSES = [
    ["pause_will_retry", "Elepé will try again."],
    ["pause_given_up", "Pause it in Spotify."],
  ] as const;

  const platters: [string, (fault: FaultCode) => TurntableViewState][] = [
    ["a record on", (fault) => needleUp({ snapshot: { ...needleUp().snapshot, fault } })],
    ["an empty platter", (fault) => ({ kind: "idle", notice: null, fault })],
  ];

  describe.each(platters)("a pause that did not arrive, with %s", (_name, state) => {
    it.each(PAUSES)("%s: takes both rows and is told as a status", (fault, todo) => {
      const { container } = setup(state(fault));

      const [title, line] = rows(container);
      expect(title).toHaveTextContent("Spotify did not pause.");
      expect(line).toHaveTextContent(todo);
      expect(screen.getByRole("status")).toHaveTextContent(describeFault(fault).explanation);
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    });
  });

  it("does not tell it again when a retry brings the same code", () => {
    const state = () => needleUp({ snapshot: { ...needleUp().snapshot, fault: "pause_will_retry" } });
    const { again } = setup(state());
    const status = screen.getByRole("status");
    const changes = new MutationObserver(() => undefined);
    changes.observe(status.parentElement!, { childList: true, characterData: true, subtree: true });

    again(state(), 30_000);

    expect(screen.getByRole("status")).toBe(status);
    expect(changes.takeRecords()).toEqual([]);
    again(needleUp({ snapshot: { ...needleUp().snapshot, fault: "pause_given_up" } }));
    expect(changes.takeRecords()).not.toEqual([]);
    changes.disconnect();
  });

  // The listener's own command comes first: a fader moved during a wait, or a refused action.
  it.each(PAUSES)("%s gives way to what the listener's own press ran into", (fault) => {
    const state = needleUp({ snapshot: { ...needleUp().snapshot, fault } });
    const handlers = {
      onDrop: vi.fn(),
      onChooseSide: vi.fn(),
      onChooseTrack: vi.fn(),
      onLift: vi.fn(),
      onFlip: vi.fn(),
      onEject: vi.fn(),
    };
    const view = render(
      <TurntableView state={state} now={0} volumeFault="rate_limited" {...handlers} />,
    );
    expect(screen.getByRole("status")).toHaveTextContent(describeFault("rate_limited").explanation);

    view.rerender(
      <TurntableView
        state={{ ...state, notice: { message: "That side is blank.", retryable: false } }}
        now={0}
        {...handlers}
      />,
    );
    expect(screen.getByRole("alert")).toHaveTextContent("That side is blank.");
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

  it("moves focus to the heading when another side is put on the platter", () => {
    const { again } = setupOpen(cued({ sides: twoSides }));
    screen.getByRole("button", { name: /^side b/i }).focus();

    again(cued({ sides: twoSides, snapshot: { ...cued().snapshot, side: 1 } }));

    expect(screen.getByRole("heading", { name: /side b on the platter/i })).toHaveFocus();
  });

  it("leaves focus on the track when only the cued track changes", () => {
    const { again } = setupOpen(cued());
    const closing = screen.getByRole("button", { name: /^closing/i });
    closing.focus();

    again(cued({ snapshot: { ...cued().snapshot, track: 2, track_ms: 0, side_ms: 600_000 } }));

    expect(screen.getByRole("button", { name: /^closing/i })).toHaveFocus();
    expect(screen.getByRole("button", { name: /^closing/i })).toHaveAttribute(
      "aria-current",
      "true",
    );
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
    cued: cued({ sides: fourSides }),
    playing: record(),
    needleUp: needleUp({ sides: fourSides }),
    runout: runout(true),
    lastRunout: runout(false, fourSides, 3),
  };

  /** Every word the listener can read or hear, the icon keys' names included. */
  const userFacingText = (container: HTMLElement) =>
    [
      container.textContent ?? "",
      ...[...container.querySelectorAll("[aria-label]")].map((el) => el.getAttribute("aria-label")),
    ].join("\n");

  it.each(Object.keys(STATES))("%s never says playlist", (name) => {
    const { container } = setup(STATES[name]!);

    expect(userFacingText(container)).not.toMatch(/playlist|queue/i);
    expect((container.textContent ?? "").length).toBeGreaterThan(0);
  });

  it("the vocabulary check passes on the question copy: a side asked, then a track, accessible names included", async () => {
    const user = userEvent.setup();
    const { container } = setupOpen(needleUp({ sides: fourSides }));

    await user.click(screen.getByRole("button", { name: /^side c/i }));
    const side = userFacingText(container);
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    await user.click(screen.getByRole("button", { name: /^a two/i }));
    const track = userFacingText(container);

    expect(side).toContain("Put side C on the platter?");
    expect(track).toContain("Move the needle to “A two”?");
    for (const text of [side, track]) {
      expect(text).toContain("You lose your place.");
      expect(text).not.toMatch(/playlist|queue/i);
    }
  });

  it("says the brief's exact words on the keys, though they show icons", () => {
    const needles = setup(cued({ sides: fourSides }));
    expect(userFacingText(needles.container)).toContain("Drop the needle");
    expect(userFacingText(needles.container)).toContain("Put back in the sleeve");
    needles.unmount();

    const flip = setup(runout(true));
    expect(userFacingText(flip.container)).toContain("Flip: turn the record over");
    flip.unmount();

    const lifted = setup(record());
    expect(userFacingText(lifted.container)).toContain("Lift the needle");
  });
});

describe("TurntableView Drop/Lift key (G3 D1)", () => {
  const KEY = { x: "10", y: "256", w: "34", h: "28" };
  const key = (name: string) => screen.getByRole("button", { name });
  const place = (el: HTMLElement) => {
    const box = el.closest<HTMLElement>(".placed")!;
    return { x: box.style.getPropertyValue("--x"), y: box.style.getPropertyValue("--y"), w: box.style.getPropertyValue("--w"), h: box.style.getPropertyValue("--h") };
  };

  it.each([
    ["cued", () => cued(), "Drop the needle"],
    ["playing", () => record(), "Lift the needle"],
    ["needle up", () => needleUp(), "Resume"],
  ] as const)("the chassis key is a button outside the aria-hidden scene named by the current transport copy when %s", (_name, make, name) => {
    setup(make());

    const button = key(name);
    expect(button.tagName).toBe("BUTTON");
    expect(place(button)).toEqual(KEY);
    expect(button.closest('[aria-hidden="true"]')).toBeNull();
    expect(button.closest(".turntable__actions")).toBeNull();
    expect(button.closest(".scene")).toBeNull();
    expect(screen.getAllByRole("button", { name: /^(Drop the needle|Lift the needle|Resume)$/ })).toEqual([button]);
  });

  it("draws the keys sheet: the idle frame at rest and the pressed frame while pressed, by pointer", () => {
    setup(cued());
    const button = key("Drop the needle");
    const frame = () => button.style.getPropertyValue("--frame");
    expect(frame()).toBe("0");

    fireEvent.pointerDown(button);
    expect(frame()).toBe("1");
    fireEvent.pointerUp(button);
    expect(frame()).toBe("0");

    fireEvent.pointerDown(button);
    fireEvent.pointerLeave(button);
    expect(frame()).toBe("0");
  });

  it("it shows its pressed frame while pressed, by keyboard: from the key going down until it comes up or focus leaves", () => {
    setup(cued());
    const button = key("Drop the needle");
    const frame = () => button.style.getPropertyValue("--frame");

    fireEvent.keyDown(button, { key: " " });
    expect(frame()).toBe("1");
    fireEvent.keyUp(button, { key: " " });
    expect(frame()).toBe("0");

    fireEvent.keyDown(button, { key: "Enter" });
    expect(frame()).toBe("1");
    fireEvent.blur(button);
    expect(frame()).toBe("0");
  });

  it("activating it sends the same command the strip key sent", async () => {
    const user = userEvent.setup();
    const cuedView = setup(cued());
    await user.click(key("Drop the needle"));
    expect([cuedView.onDrop.mock.calls.length, cuedView.onLift.mock.calls.length]).toEqual([1, 0]);
    cuedView.unmount();

    const playing = setup(record());
    await user.click(key("Lift the needle"));
    expect([playing.onLift.mock.calls.length, playing.onDrop.mock.calls.length]).toEqual([1, 0]);
    playing.unmount();

    const lifted = setup(needleUp());
    await user.click(key("Resume"));
    expect(lifted.onDrop).toHaveBeenCalledTimes(1);
    expect(lifted.onLift).not.toHaveBeenCalled();
  });

  it("works from the keyboard: Enter and Space activate it", async () => {
    const user = userEvent.setup();
    const view = setup(cued());
    key("Drop the needle").focus();
    await user.keyboard("{Enter}");
    await user.keyboard(" ");
    expect(view.onDrop).toHaveBeenCalledTimes(2);
  });

  it("is only drawn, not a control, when there is nothing to drop or lift (no record, runout)", () => {
    for (const state of [{ kind: "idle", notice: null } as TurntableViewState, runout(true)]) {
      const view = setup(state);
      expect(screen.queryByRole("button", { name: /Drop the needle|Lift the needle|Resume/ })).toBeNull();
      const art = document.querySelector<HTMLElement>(".drop-lift");
      expect(art).not.toBeNull();
      expect(art).toHaveAttribute("aria-hidden", "true");
      expect(art!.tagName).not.toBe("BUTTON");
      expect(place(art!)).toEqual(KEY);
      view.unmount();
    }
  });

  it("is inert while the sleeve is out, like the rest of the device", () => {
    setup(cued());
    fireEvent.click(screen.getByRole("button", { name: "Open the back of the sleeve" }));

    expect(key("Drop the needle").closest("[inert]")).not.toBeNull();
  });

  it("there is no floating play/pause key and the strip keeps only the back key and Flip", () => {
    setup(runout(true));

    expect(document.querySelector('[data-icon="play"], [data-icon="pause"]')).toBeNull();
    const strip = document.querySelector<HTMLElement>(".turntable__actions")!;
    expect(within(strip).getAllByRole("button").map((k) => k.getAttribute("aria-label"))).toEqual([
      "Flip: turn the record over",
      "Put back in the sleeve",
    ]);
  });
});

describe("TurntableView actions strip", () => {
  const strip = () => document.querySelector<HTMLElement>(".turntable__actions")!;

  it.each([
    ["cued", () => cued(), ["Put back in the sleeve"]],
    ["playing", () => record(), []],
    ["needle up", () => needleUp(), ["Put back in the sleeve"]],
    ["runout", () => runout(true), ["Flip: turn the record over", "Put back in the sleeve"]],
  ] as const)("is one row of keys and nothing else when %s: no play or pause key, the Drop/Lift key is on the chassis", (_name, make, names) => {
    setup(make());

    const keys = within(strip()).queryAllByRole("button");
    expect([...strip().children]).toEqual(keys);
    expect(keys.map((key) => key.getAttribute("aria-label") ?? key.textContent)).toEqual([...names]);
    expect(strip().querySelector('[data-icon="play"], [data-icon="pause"]')).toBeNull();
    expect(document.querySelector('[data-icon="play"], [data-icon="pause"]')).toBeNull();
  });

  it("the back icon key keeps its accessible name and handler", async () => {
    const user = userEvent.setup();
    const cuedView = setup(cued());
    const back = screen.getByRole("button", { name: "Put back in the sleeve" });
    expect(back).toHaveAttribute("data-icon", "back");
    await user.click(back);
    expect(cuedView.onEject).toHaveBeenCalledTimes(1);
  });

  it("Flip stays a text key", async () => {
    const user = userEvent.setup();
    const flip = setup(runout(true));
    const key = screen.getByRole("button", { name: "Flip: turn the record over" });
    expect(key).toHaveTextContent("Flip");
    expect(key).not.toHaveAttribute("data-icon");
    await user.click(key);
    expect(flip.onFlip).toHaveBeenCalledTimes(1);
  });

  it("shows the letter of a side on another disc, and names the whole action", () => {
    setup(runout(true, fourSides, 1));

    const key = screen.getByRole("button", { name: "Put on side C" });
    expect(key).toHaveTextContent("Side C");
    expect(key).not.toHaveAttribute("data-icon");
  });

  // WCAG 2.5.3: the name of a key contains the words it shows.
  it.each([
    ["Flip", () => runout(true)],
    ["Side C", () => runout(true, fourSides, 1)],
  ] as const)("the %s key's name contains its visible label", (label, make) => {
    setup(make());

    const key = screen.getByRole("button", { name: new RegExp(label, "i") });
    expect(key).toHaveTextContent(label);
    expect(key.getAttribute("aria-label")?.toLowerCase()).toContain(label.toLowerCase());
  });

  it("the flip key name starts with its visible label and still says what it does", () => {
    setup(runout(true));

    const key = screen.getByRole("button", { name: /^flip/i });
    expect(key).toHaveAccessibleName("Flip: turn the record over");
    expect(key.getAttribute("aria-label")?.startsWith(key.textContent ?? "?")).toBe(true);
  });
});

describe("row 2 of the display holds the heading alone (R2-3)", () => {
  const row = () => document.querySelector<HTMLElement>(".turntable__line")!;
  const live = () =>
    [...document.querySelectorAll('[role="status"], [role="alert"], [aria-live]')].map((el) => el.textContent);

  it("holds the heading and nothing drawn beside it: no clock element is in the row", () => {
    setup(record(), 65_000);

    expect(row().querySelector(".turntable__time")).toBeNull();
    expect([...row().children].map((el) => el.tagName)).toEqual(["H2", "SPAN"]);
    expect(within(row()).getByRole("heading", { name: "Playing side A" })).toBeInTheDocument();
    // what is drawn in the row is the heading's text and not a time
    expect(row().querySelector("h2")).toHaveTextContent(/^Playing side A$/);
  });

  it("follows the heading with the spoken clock as sr-only text in today's wording, not a live region", () => {
    setup(record(), 65_000);
    const heading = screen.getByRole("heading", { name: "Playing side A" });
    const spoken = heading.nextElementSibling as HTMLElement;

    expect(spoken).toHaveClass("sr-only");
    expect(spoken).toHaveTextContent(/^1:06 of 15:00$/);
    expect(spoken.closest('[role="status"], [role="alert"], [aria-live]')).toBeNull();
    expect(spoken).not.toHaveAttribute("role");
    expect(spoken).not.toHaveAttribute("aria-live");
  });

  it.each([
    ["the needle up", needleUp(), "5:20 of 15:00"],
    ["a cued record", cued(), "0:00 of 15:00"],
    ["the runout", runout(true), "15:00 of 15:00"],
  ])("speaks the clock for %s, and for nothing else", (_name, state, spoken) => {
    setup(state);

    expect(screen.getByText(spoken)).toHaveClass("sr-only");
    expect(row().querySelector(".turntable__time")).toBeNull();
  });

  it("has no spoken clock for an empty platter or a blank side", () => {
    const { again } = setup({ kind: "idle", notice: null });

    expect(screen.queryByText(/\d:\d\d of /)).toBeNull();
    again(cued({ snapshot: snapshot({ phase: "cued", side: 1, track: null, track_ms: null, side_ms: null }) }));
    expect(screen.queryByText(/\d:\d\d of /)).toBeNull();
  });

  it("changes no live region on a tick: only the spoken clock moves", () => {
    const { again } = setup(record(), 5_000);
    const before = live();

    again(record(), 6_000);

    expect(live()).toEqual(before);
    expect(screen.getByText("0:07 of 15:00")).toHaveClass("sr-only");
  });

  it("keeps both numbers for the spoken clock when the plate shows the elapsed time alone", () => {
    const long: AlbumSidesView = {
      ...sides,
      sides: [{ ...sides.sides[0]!, duration_ms: 100 * 60_000, tracks: [{ title: "One", duration_ms: 100 * 60_000 }] }],
    };
    setup(record({ sides: long }), 65_000);

    expect(screen.getByText("1:06 of 100:00")).toHaveClass("sr-only");
    expect(document.querySelector(".plate__text")).toHaveTextContent(/^1:06$/);
  });
});


describe("the deck stays drawn through an eject (R3-3)", () => {
  const empty: TurntableViewState = { kind: "idle", notice: null };
  const strip = (container: HTMLElement) => container.querySelector<HTMLElement>(".turntable__actions")!;
  const keys = (container: HTMLElement) => [...strip(container).querySelectorAll("button")].map((key) => key.getAttribute("aria-label"));
  const counter = () => document.querySelector(".plate__text")!.textContent;
  const handlers = () => ({
    onDrop: vi.fn(),
    onChooseSide: vi.fn(),
    onChooseTrack: vi.fn(),
    onLift: vi.fn(),
    onFlip: vi.fn(),
    onEject: vi.fn(),
  });

  /** The view the way the container draws it during an eject: the state is empty, the record that left is `shown`. */
  function ejecting(shown: RecordState, tripping = true, now = 0) {
    const on = handlers();
    const view = render(<TurntableView state={empty} shown={shown} tripping={tripping} now={now} {...on} />);
    return { ...on, ...view };
  }

  it.each([
    ["cued", cued(), ["Put back in the sleeve"]],
    ["needle up", needleUp(), ["Put back in the sleeve"]],
    ["run out", runout(true), ["Flip: turn the record over", "Put back in the sleeve"]],
  ] as const)(
    "with the state idle and a %s record shown, the same strip keys and counter are drawn, the strip is inert, a press sends nothing, and the display says the platter is empty",
    (_name, shown, expected) => {
      const live = render(<TurntableView state={shown} now={20_000} {...handlers()} />);
      const [liveKeys, liveCounter] = [keys(live.container), counter()];
      live.unmount();
      expect(liveKeys).toEqual(expected);
      expect(liveCounter).not.toBe("");

      const { container, onEject, onFlip } = ejecting(shown, true, 20_000);

      expect(keys(container)).toEqual(liveKeys);
      expect(counter()).toBe(liveCounter);
      expect(strip(container)).toBeVisible();
      expect(strip(container)).toHaveAttribute("inert");
      for (const key of strip(container).querySelectorAll("button")) fireEvent.click(key);
      expect(onEject).not.toHaveBeenCalled();
      expect(onFlip).not.toHaveBeenCalled();
      expect(screen.getByRole("heading", { name: "The platter is empty", hidden: true })).toBeInTheDocument();
    },
  );

  it("draws no strip and no counter for a state with no record shown, as before", () => {
    const { container } = render(<TurntableView state={empty} shown={null} now={0} {...handlers()} />);

    expect(strip(container)).not.toBeVisible();
    expect(keys(container)).toEqual([]);
    expect(counter()).toBe("");
  });

  it("the kept view feeds no display, live region or announcement: only the empty platter is told", () => {
    const { container } = ejecting(record({ snapshot: snapshot({ phase: "playing", track: 1, side_ms: 400_000 }) }), true, 5_000);

    expect(screen.queryByText(/now playing/i)).toBeNull();
    expect(container.querySelector("progress")).toBeNull();
    expect(screen.queryByText(/\d:\d\d of /)).toBeNull();
    const told = [...container.querySelectorAll('[role="status"], [role="alert"], [aria-live]')].map((el) => el.textContent);
    expect(told.every((text) => !/Middle|Opening|Playing side|Alpha|First Artist/.test(text ?? ""))).toBe(true);
    expect(container.querySelector(".display")).not.toHaveTextContent(/Alpha|Middle|Playing side/);

    const runoutKept = render(<TurntableView state={empty} shown={runout(false)} now={0} {...handlers()} />);
    expect(runoutKept.container.querySelector("p")).toBeNull();
    expect(screen.queryByText(/nothing more will play/i)).toBeNull();
    expect(screen.queryByText(/last side/i)).toBeNull();
  });

  describe("the fader under the shelf panel (R3-7)", () => {
    const fader = <button type="button">Fader</button>;
    const faderKey = () => screen.getByRole("button", { name: "Fader" });

    it("is inert while there is no record, a kept record included, and the Drop key stays outside that inert", () => {
      render(<TurntableView state={empty} shown={record()} tripping now={0} fader={fader} {...handlers()} />);

      expect(faderKey().closest("[inert]")).not.toBeNull();
      expect(screen.getByRole("button", { name: "Lift the needle" }).closest("[inert]")).toBeNull();
    });

    it("is operable with a record on and inert again when the sleeve back is out", () => {
      const view = render(<TurntableView state={cued()} now={0} fader={fader} {...handlers()} />);

      expect(faderKey().closest("[inert]")).toBeNull();
      fireEvent.click(screen.getByRole("button", { name: "Open the back of the sleeve" }));
      expect(faderKey().closest("[inert]")).not.toBeNull();
      view.unmount();

      render(<TurntableView state={empty} now={0} fader={fader} {...handlers()} />);
      expect(faderKey().closest("[inert]")).not.toBeNull();
    });
  });

  describe("the Drop key (R3-8)", () => {
    const dropKey = (name: string) => screen.getByRole("button", { name });

    it("during an eject it is drawn from the kept record, aria-disabled and focusable, and a press sends no command", () => {
      const { onLift } = ejecting(record(), true);
      const key = dropKey("Lift the needle");

      expect(key).toHaveAttribute("aria-disabled", "true");
      expect(key).not.toHaveAttribute("disabled");
      expect(key.closest("[inert]")).toBeNull();
      key.focus();
      expect(key).toHaveFocus();
      fireEvent.click(key);
      expect(onLift).not.toHaveBeenCalled();
    });

    it("during a load and a disc change the state has a record and the key is aria-disabled too", () => {
      const on = handlers();
      const { rerender } = render(<TurntableView state={cued()} tripping now={0} {...on} />);
      expect(dropKey("Drop the needle")).toHaveAttribute("aria-disabled", "true");
      fireEvent.click(dropKey("Drop the needle"));
      expect(on.onDrop).not.toHaveBeenCalled();

      rerender(<TurntableView state={cued()} now={0} {...on} />);
      expect(dropKey("Drop the needle")).not.toHaveAttribute("aria-disabled");
      fireEvent.click(dropKey("Drop the needle"));
      expect(on.onDrop).toHaveBeenCalledTimes(1);
    });

    it("the sleeve in the bay, Flip and Put back are aria-disabled and do nothing during a trip, and work again when it ends", () => {
      const on = handlers();
      const ranOut = runout(true);
      const { rerender } = render(<TurntableView state={ranOut} tripping now={0} {...on} />);
      const names = [/open the back of the sleeve/i, /^flip/i, /put back in the sleeve/i];

      for (const name of names) {
        const key = screen.getByRole("button", { name });
        expect(key).toHaveAttribute("aria-disabled", "true");
        expect(key).not.toHaveAttribute("disabled");
        key.focus();
        expect(key).toHaveFocus();
        fireEvent.click(key);
      }
      expect(screen.queryByRole("dialog")).toBeNull();
      expect(on.onFlip).not.toHaveBeenCalled();
      expect(on.onEject).not.toHaveBeenCalled();

      rerender(<TurntableView state={ranOut} now={0} {...on} />);
      for (const name of names) expect(screen.getByRole("button", { name })).not.toHaveAttribute("aria-disabled");
      fireEvent.click(screen.getByRole("button", { name: names[1] }));
      fireEvent.click(screen.getByRole("button", { name: names[2] }));
      expect(on.onFlip).toHaveBeenCalledTimes(1);
      expect(on.onEject).toHaveBeenCalledTimes(1);
      fireEvent.click(screen.getByRole("button", { name: names[0] }));
      expect(screen.getByRole("dialog")).toBeInTheDocument();
    });

    it("a side playing says to lift the needle, but not during a trip", () => {
      render(<TurntableView state={record()} tripping now={0} {...handlers()} />);

      fireEvent.click(screen.getByRole("button", { name: /open the back of the sleeve/i }));
      expect(screen.queryByText("Lift the needle first.")).toBeNull();
    });

    it("is available again as the state allows when the trip ends, and is not derived from the engine being busy: a lift in flight still works", () => {
      const on = handlers();
      render(<TurntableView state={record()} tripping={false} now={0} {...on} />);

      expect(dropKey("Lift the needle")).not.toHaveAttribute("aria-disabled");
      fireEvent.click(dropKey("Lift the needle"));
      expect(on.onLift).toHaveBeenCalledTimes(1);
    });

    it("is plain art again once the kept record is let go", () => {
      const on = handlers();
      const { rerender, container } = render(<TurntableView state={empty} shown={record()} tripping now={0} {...on} />);
      expect(screen.getByRole("button", { name: "Lift the needle" })).toBeInTheDocument();

      rerender(<TurntableView state={empty} shown={null} now={0} {...on} />);

      expect(screen.queryByRole("button", { name: "Lift the needle" })).toBeNull();
      expect(container.querySelector(".drop-lift")).toHaveAttribute("aria-hidden", "true");
    });

    it("keeps focus through the eject when it has it, and focus goes to the heading from a key of the strip", () => {
      const on = handlers();
      const { rerender } = render(<TurntableView state={cued()} shown={cued()} tripping now={0} {...on} />);
      dropKey("Drop the needle").focus();

      rerender(<TurntableView state={empty} shown={cued()} tripping now={0} {...on} />);
      expect(dropKey("Drop the needle")).toHaveFocus();

      const other = render(<TurntableView state={cued()} shown={cued()} tripping now={0} {...on} />);
      const eject = other.container.querySelector<HTMLElement>('.turntable__actions [aria-label="Put back in the sleeve"]')!;
      eject.focus();
      other.rerender(<TurntableView state={empty} shown={cued()} tripping now={0} {...on} />);
      expect(screen.getAllByRole("heading", { name: /platter is empty/i, hidden: true }).at(-1)).toHaveFocus();
    });
  });
});

describe("TurntableView with Settings open over it: the margins beside the panel are bare", () => {
  const strip = (container: HTMLElement) => container.querySelector<HTMLElement>(".turntable__actions")!;
  const section = (container: HTMLElement) => container.querySelector("section.turntable")!;
  const view = (state: TurntableViewState, settingsOpen: boolean) => (
    <TurntableView
      state={state}
      now={0}
      settingsOpen={settingsOpen}
      onDrop={vi.fn()}
      onChooseSide={vi.fn()}
      onChooseTrack={vi.fn()}
      onLift={vi.fn()}
      onFlip={vi.fn()}
      onEject={vi.fn()}
    />
  );

  it("hides the strip, which stays mounted with its keys, and marks the section; closing gives both back", () => {
    const { container, rerender } = render(view(cued(), false));
    const before = strip(container);
    const key = screen.getByRole("button", { name: "Put back in the sleeve" });
    expect(before).toBeVisible();
    expect(section(container)).not.toHaveAttribute("data-settings");

    rerender(view(cued(), true));

    expect(strip(container)).toBe(before);
    expect(before).not.toBeVisible();
    expect(before).toContainElement(key);
    expect(section(container)).toHaveAttribute("data-settings");

    rerender(view(cued(), false));

    expect(before).toBeVisible();
    expect(section(container)).not.toHaveAttribute("data-settings");
    expect(screen.getByRole("button", { name: "Put back in the sleeve" })).toBe(key);
  });

  it("over the open sleeve: the same back with the same question stays mounted, and the strip stays hidden after", () => {
    const { container, rerender } = render(view(needleUp({ sides: twoSides }), false));
    openSleeve();
    fireEvent.click(screen.getByRole("button", { name: /^Side B/ }));
    const dialog = screen.getByRole("dialog", { name: "Back of the sleeve" });
    const question = screen.getByRole("group", { name: "Confirm the choice" });

    for (const open of [true, false]) {
      rerender(view(needleUp({ sides: twoSides }), open));

      expect(screen.getByRole("dialog", { name: "Back of the sleeve" })).toBe(dialog);
      expect(screen.getByRole("group", { name: "Confirm the choice" })).toBe(question);
      expect(strip(container)).not.toBeVisible();
    }
  });
});
