import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { fourSides, sides, snapshot, twoSides } from "./testFixtures";
import { TurntableView } from "./TurntableView";
import type { AlbumSidesView, TurntableSnapshot, TurntableViewState } from "./turntableState";

const OPEN = { name: "Open the back of the sleeve" };

const record = (
  over: Partial<TurntableSnapshot>,
  on: AlbumSidesView | null = twoSides,
): TurntableViewState => ({
  kind: "record",
  snapshot: snapshot(over),
  at: 0,
  sides: on,
  notice: null,
});
const cued = (on?: AlbumSidesView | null) =>
  record({ phase: "cued", track: null, track_ms: null, side_ms: null }, on);
const needleUp = () => record({ phase: "needle_up", track: 1, track_ms: 20_000, side_ms: 320_000 });

const handlers = () => ({
  onDrop: vi.fn(),
  onChooseSide: vi.fn(),
  onChooseTrack: vi.fn(),
  onLift: vi.fn(),
  onFlip: vi.fn(),
  onEject: vi.fn(),
  onRetry: vi.fn(),
});

function setup(state: TurntableViewState) {
  const on = handlers();
  const view = render(<TurntableView state={state} now={0} {...on} />);
  const again = (next: TurntableViewState) =>
    view.rerender(<TurntableView state={next} now={0} {...on} />);
  return { ...on, ...view, again };
}

describe("the sleeve in the bay", () => {
  it.each([
    ["cued", cued()],
    ["needle up", needleUp()],
    ["runout", record({ phase: "runout" })],
  ])("is a button that opens the back of the sleeve when %s", (_, state) => {
    setup(state);

    expect(screen.getByRole("button", OPEN)).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("is not offered while a side plays, with no sides known, or with nothing on the platter", () => {
    const { again } = setup(record({ phase: "playing" }));
    expect(screen.queryByRole("button", OPEN)).not.toBeInTheDocument();

    again(cued(null));
    expect(screen.queryByRole("button", OPEN)).not.toBeInTheDocument();

    again({ kind: "idle", notice: null });
    expect(screen.queryByRole("button", OPEN)).not.toBeInTheDocument();
  });
});

describe("the back of the sleeve", () => {
  it("opens as a dialog with the sides grouped by disc and the tracks, and takes the focus", async () => {
    const user = userEvent.setup();
    setup(cued(fourSides));

    await user.click(screen.getByRole("button", OPEN));

    const dialog = screen.getByRole("dialog", { name: "Back of the sleeve" });
    expect(dialog).toHaveAttribute("aria-modal", "true");
    expect(dialog).toHaveFocus();
    expect(within(dialog).getByRole("group", { name: "Disc 1" })).toBeInTheDocument();
    expect(within(dialog).getByRole("group", { name: "Disc 2" })).toBeInTheDocument();
    expect(within(dialog).getByRole("list", { name: "Tracks on side A" })).toBeInTheDocument();
  });

  it("keeps Tab and Shift+Tab inside while it is open", async () => {
    const user = userEvent.setup();
    setup(cued(twoSides));
    await user.click(screen.getByRole("button", OPEN));
    const dialog = screen.getByRole("dialog");

    for (let i = 0; i < 12; i++) {
      await user.tab();
      expect(dialog).toContainElement(document.activeElement as HTMLElement);
    }
    for (let i = 0; i < 12; i++) {
      await user.tab({ shift: true });
      expect(dialog).toContainElement(document.activeElement as HTMLElement);
    }
  });

  it("closes with Escape and gives the focus back to the sleeve in the bay", async () => {
    const user = userEvent.setup();
    setup(cued());
    await user.click(screen.getByRole("button", OPEN));

    await user.keyboard("{Escape}");

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByRole("button", OPEN)).toHaveFocus();
  });

  it("closes with its Close button and gives the focus back to the bay", async () => {
    const user = userEvent.setup();
    const { onChooseSide, onChooseTrack } = setup(cued());
    await user.click(screen.getByRole("button", OPEN));

    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Close" }));

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByRole("button", OPEN)).toHaveFocus();
    expect(onChooseSide).not.toHaveBeenCalled();
    expect(onChooseTrack).not.toHaveBeenCalled();
  });

  it("cues a track at once when cued and returns the sleeve to the bay", async () => {
    const user = userEvent.setup();
    const { onChooseTrack, onDrop } = setup(cued(sides));
    await user.click(screen.getByRole("button", OPEN));

    await user.click(screen.getByRole("button", { name: /^closing/i }));

    expect(onChooseTrack).toHaveBeenCalledWith(2);
    expect(onDrop).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByRole("button", OPEN)).toHaveFocus();
  });

  it("puts a side on at once at the runout and returns the sleeve to the bay", async () => {
    const user = userEvent.setup();
    const { onChooseSide } = setup(record({ phase: "runout", has_next_side: true }));
    await user.click(screen.getByRole("button", OPEN));

    await user.click(screen.getByRole("button", { name: /^side b/i }));

    expect(onChooseSide).toHaveBeenCalledWith(1);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("asks before it gives up the place with the needle up, and stays open until confirmed", async () => {
    const user = userEvent.setup();
    const { onChooseTrack } = setup(needleUp());
    await user.click(screen.getByRole("button", OPEN));

    await user.click(screen.getByRole("button", { name: /^closing/i }));

    expect(onChooseTrack).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(screen.getByText(/move the needle to “closing”/i)).toHaveFocus();

    await user.tab();
    await user.keyboard("{Enter}");

    expect(onChooseTrack).toHaveBeenCalledWith(2);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("cancels the question with Escape first and only then closes the sleeve", async () => {
    const user = userEvent.setup();
    setup(needleUp());
    await user.click(screen.getByRole("button", OPEN));
    await user.click(screen.getByRole("button", { name: /^closing/i }));

    await user.keyboard("{Escape}");
    expect(screen.queryByText(/move the needle to/i)).not.toBeInTheDocument();
    expect(screen.getByRole("dialog")).toBeInTheDocument();

    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("closes by itself when the side starts to play", async () => {
    const user = userEvent.setup();
    const { again } = setup(cued());
    await user.click(screen.getByRole("button", OPEN));

    again(record({ phase: "playing" }));

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});
