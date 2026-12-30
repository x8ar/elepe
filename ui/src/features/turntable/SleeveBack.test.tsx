import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import {
  TextMetricsContext,
  textMetricsValue,
  type TextMetricsValue,
} from "../window/TextMetricsContext";
import { fourSides, reduceMotion, restoreMotion, sides, snapshot, twoSides } from "./testFixtures";
import { TurntableView } from "./TurntableView";
import type { AlbumSidesView, TurntableSnapshot, TurntableViewState } from "./turntableState";

beforeEach(reduceMotion);
afterEach(restoreMotion);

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

  it("is withheld while a side plays and not offered with no sides known or with nothing on the platter", () => {
    const { again } = setup(record({ phase: "playing" }));
    expect(screen.getByRole("button", OPEN)).toHaveAttribute("aria-disabled", "true");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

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
    expect(screen.getByText(/move the needle to “closing”/i).closest("p")).toHaveFocus();

    // the question, then Cancel, then Confirm (R5-12)
    await user.tab();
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

const track = (title: string) => ({ title, duration_ms: 180_000 });

/** Side A has 24 tracks and side B one; both are on disc 1. */
const longSide: AlbumSidesView = {
  ...sides,
  title: "Long",
  sides: [
    {
      label: "A",
      disc: 1,
      blank: false,
      duration_ms: 24 * 180_000,
      tracks: Array.from({ length: 24 }, (_, n) => track(`Track ${String(n + 1).padStart(2, "0")}`)),
    },
    { label: "B", disc: 1, blank: false, duration_ms: 180_000, tracks: [track("Flip side")] },
  ],
};

/** Twenty-four sides, A to X, two to a disc: more discs than two rows of keys hold. */
const twelveSides: AlbumSidesView = {
  ...sides,
  title: "Box",
  sides: Array.from({ length: 24 }, (_, n) => ({
    label: String.fromCharCode(65 + n),
    disc: Math.floor(n / 2) + 1,
    blank: false,
    duration_ms: 180_000,
    tracks: [track(`${String.fromCharCode(65 + n)} one`)],
  })),
};

function setupAt(state: TurntableViewState, value: TextMetricsValue) {
  const on = handlers();
  render(
    <TextMetricsContext.Provider value={value}>
      <TurntableView state={state} now={0} {...on} />
    </TextMetricsContext.Provider>,
  );
  return on;
}

/** The track buttons on the page, in order (the full title is the line's name). */
const trackNames = () =>
  within(screen.getByRole("list", { name: /^tracks on side/i }))
    .getAllByRole("listitem")
    .map((item) => within(item).getByRole("group").getAttribute("aria-label"));

describe("the back of the sleeve, laid out", () => {
  it("shows the letter on each side key and keeps the full name", async () => {
    const user = userEvent.setup();
    setupAt(cued(sides), textMetricsValue(3, "pixel"));
    await user.click(screen.getByRole("button", OPEN));

    const a = screen.getByRole("button", { name: "Side A 15:00" });
    const b = screen.getByRole("button", { name: "Side B, blank" });
    expect(a).toHaveTextContent(/^A$/);
    expect(b).toHaveTextContent(/^B$/);
    expect(b).toBeDisabled();
    expect(screen.getByRole("heading", { name: "Choose a side" })).toHaveClass("sr-only");
  });

  it.each([
    [2, 2],
    [3, 5],
  ])("pages the tracks: at %sx pixel with one row of side keys a page holds %s", async (scale, count) => {
    const user = userEvent.setup();
    setupAt(cued(longSide), textMetricsValue(scale, "pixel"));
    await user.click(screen.getByRole("button", OPEN));

    expect(trackNames()).toHaveLength(count);
    expect(trackNames()[0]).toBe("Track 01");
    expect(screen.getByText(`Page 1 of ${Math.ceil(24 / count)}`)).toBeInTheDocument();
  });

  it("reaches every track of a 24-track side by paging", async () => {
    const user = userEvent.setup();
    const { onChooseTrack } = setupAt(cued(longSide), textMetricsValue(3, "pixel"));
    await user.click(screen.getByRole("button", OPEN));

    for (let page = 1; page < 5; page++) {
      await user.click(screen.getByRole("button", { name: "Next page" }));
    }
    expect(screen.getByText("Page 5 of 5")).toBeInTheDocument();
    expect(trackNames()).toEqual(["Track 21", "Track 22", "Track 23", "Track 24"]);
    await user.click(screen.getByRole("button", { name: /^track 24/i }));

    expect(onChooseTrack).toHaveBeenCalledWith(23);
  });

  it("opens on the page that holds the track the needle was lifted from", async () => {
    const user = userEvent.setup();
    setupAt(
      record({ phase: "needle_up", track: 20, track_ms: 5_000, side_ms: 1_000_000 }, longSide),
      textMetricsValue(3, "pixel"),
    );
    await user.click(screen.getByRole("button", OPEN));

    expect(screen.getByText("Page 5 of 5")).toBeInTheDocument();
    expect(trackNames()).toContain("Track 21");
  });

  it("reaches every one of twenty-four sides by paging the side keys, in the row of the keys", async () => {
    const user = userEvent.setup();
    const { onChooseSide } = setupAt(record({ phase: "runout" }, twelveSides), textMetricsValue(2, "pixel"));
    await user.click(screen.getByRole("button", OPEN));

    expect(screen.getByText("Sides 1 of 4")).toBeInTheDocument();
    expect(screen.getAllByRole("group", { name: /^disc/i }).length).toBeGreaterThan(1);
    expect(screen.queryByRole("button", { name: /^side x/i })).toBeNull();
    for (let page = 1; page < 4; page++) {
      await user.click(screen.getByRole("button", { name: "Next sides" }));
    }
    await user.click(screen.getByRole("button", { name: /^side x/i }));

    expect(onChooseSide).toHaveBeenCalledWith(23);
  });

  it("asking a question never moves the list: the question takes the room of the pager", async () => {
    const user = userEvent.setup();
    setupAt(
      record({ phase: "needle_up", track: 1, track_ms: 20_000, side_ms: 320_000 }, longSide),
      textMetricsValue(3, "pixel"),
    );
    await user.click(screen.getByRole("button", OPEN));
    const list = screen.getByRole("list", { name: /^tracks on side/i });
    const before = trackNames();
    const region = list.closest(".pager-region")!;
    expect(screen.getByText("Page 1 of 5")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /^track 03/i }));

    const confirm = screen.getByRole("group", { name: "Confirm the choice" });
    expect(screen.getByRole("list", { name: /^tracks on side/i })).toBe(list);
    expect(trackNames()).toEqual(before);
    expect(list.closest(".pager-region")).toBe(region);
    expect(region).toContainElement(confirm);
    // the position is the question's now, spoken and not drawn
    expect(within(confirm).getByText("Page 1 of 5")).toHaveClass("sr-only");
    expect(confirm.querySelectorAll(".pager__status")).toHaveLength(0);
    expect(within(confirm).getByRole("button", { name: "Confirm" })).toBeInTheDocument();
    expect(within(confirm).getByRole("button", { name: "Cancel" })).toBeInTheDocument();
    // the prompt is one line before the keys
    const keys = within(confirm).getAllByRole("button");
    expect(confirm.firstElementChild!.tagName).toBe("P");
    expect(keys[0]!.compareDocumentPosition(keys[1]!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});

/** Side A on the platter with three tracks, and a side B of 24 to ask for, needle up. */
const askingSides: AlbumSidesView = {
  ...sides,
  title: "Asking",
  sides: [
    sides.sides[0]!,
    {
      label: "B",
      disc: 1,
      blank: false,
      duration_ms: 24 * 180_000,
      tracks: Array.from({ length: 24 }, (_, n) => track(`B ${String(n + 1).padStart(2, "0")}`)),
    },
  ],
};

describe("the paged question, by keyboard", () => {
  async function askForB() {
    const user = userEvent.setup();
    const on = setupAt(
      record({ phase: "needle_up", track: 1, track_ms: 20_000, side_ms: 320_000 }, askingSides),
      textMetricsValue(2, "pixel"),
    );
    await user.click(screen.getByRole("button", OPEN));
    await user.click(screen.getByRole("button", { name: /^side b/i }));
    return { user, ...on };
  }
  const question = () => screen.getByText("Put side B on the platter?").closest("p")!;

  it("the question text takes the focus when it opens and Enter there never chooses", async () => {
    const { user, onChooseSide, onChooseTrack } = await askForB();

    expect(question()).toHaveFocus();
    await user.keyboard("{Enter}{Enter}");

    expect(onChooseSide).not.toHaveBeenCalled();
    expect(onChooseTrack).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("Tab from the question reaches Previous page, Next page, Cancel and Confirm in that order (R5-12), and wraps to the first key of the sleeve", async () => {
    const { user } = await askForB();
    const dialog = screen.getByRole("dialog");
    const reached: (string | null)[] = [];

    for (let key = 0; key < 4; key++) {
      await user.tab();
      reached.push((document.activeElement as HTMLElement).getAttribute("aria-label") ?? document.activeElement!.textContent);
    }
    expect(reached).toEqual(["Previous page", "Next page", "Cancel", "Confirm"]);
    // Close is not offered while asking, so the next Tab leaves the last key for the first of the sleeve
    expect(within(dialog).queryByRole("button", { name: "Close" })).toBeNull();
    await user.tab();
    expect(document.activeElement).toBe(within(dialog).getAllByRole("button")[0]);
    expect(within(dialog).getAllByRole("button")[0]).toHaveAccessibleName(/^Side A/);
  });

  it("Shift+Tab from the first key of the sleeve wraps to Confirm, the last key of the question (R5-12)", async () => {
    const { user } = await askForB();
    within(screen.getByRole("dialog")).getAllByRole("button")[0]!.focus();

    await user.tab({ shift: true });

    expect(screen.getByRole("button", { name: "Confirm" })).toHaveFocus();
  });

  it("Page Up and Page Down page the question's list from inside its region", async () => {
    const { user } = await askForB();
    const titlesOnPage = () =>
      within(screen.getByRole("list", { name: "Tracks on side B" }))
        .getAllByRole("listitem")
        .map((item) => within(item).getByRole("group").getAttribute("aria-label"));
    expect(question()).toHaveFocus();

    await user.keyboard("{PageDown}");
    expect(titlesOnPage()).toEqual(["B 03", "B 04"]);
    screen.getByRole("button", { name: "Confirm" }).focus();
    await user.keyboard("{PageDown}{PageUp}{PageUp}");

    expect(titlesOnPage()).toEqual(["B 01", "B 02"]);
    expect(screen.getByRole("button", { name: "Confirm" })).toHaveFocus();
  });

  it("Escape on a paging key cancels the question first and the sleeve second", async () => {
    const { user } = await askForB();
    screen.getByRole("button", { name: "Next page" }).focus();

    await user.keyboard("{Escape}");
    expect(screen.queryByRole("group", { name: "Confirm the choice" })).toBeNull();
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(screen.getByRole("list", { name: "Tracks on side A" })).toBeInTheDocument();

    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("the focus stays on the key pressed after the page turns", async () => {
    const { user } = await askForB();
    const next = screen.getByRole("button", { name: "Next page" });
    next.focus();

    await user.keyboard("{Enter}");
    await user.keyboard(" ");

    expect(screen.getByText("Page 3 of 12")).toBeInTheDocument();
    expect(next).toHaveFocus();
    const previous = screen.getByRole("button", { name: "Previous page" });
    previous.focus();
    await user.keyboard("{Enter}");
    expect(screen.getByText("Page 2 of 12")).toBeInTheDocument();
    expect(previous).toHaveFocus();
  });
});

describe("Spotify's logo on the back of the sleeve", () => {
  const MARK = { name: "Open Spotify" };
  const open = async (state: TurntableViewState, onOpenSpotify?: (albumId: string) => Promise<void>) => {
    render(<TurntableView state={state} now={0} {...handlers()} onOpenSpotify={onOpenSpotify} />);
    await userEvent.click(screen.getByRole("button", OPEN));
    return screen.getByRole("dialog");
  };

  it.each([
    ["cued", cued()],
    ["at the runout, where Close is alone", record({ phase: "runout" })],
  ])("follows Close and opens this album when %s", async (_, state) => {
    const onOpenSpotify = vi.fn(() => Promise.resolve());
    const dialog = await open(state, onOpenSpotify);

    const mark = within(dialog).getByRole("button", MARK);
    expect(mark.previousElementSibling).toBe(within(dialog).getByRole("button", { name: "Close" }));
    // Black, on the light card.
    expect(mark.querySelector("img")!.src).toContain("logo-black");
    await userEvent.click(mark);

    expect(onOpenSpotify).toHaveBeenCalledExactlyOnceWith(twoSides.album_id);
  });

  it("leaves the row to the question while it is asked", async () => {
    const dialog = await open(needleUp(), () => Promise.resolve());
    expect(within(dialog).getByRole("button", MARK)).toBeInTheDocument();

    await userEvent.click(within(dialog).getByRole("button", { name: /side b/i }));

    expect(within(dialog).getByRole("button", { name: "Confirm" })).toBeInTheDocument();
    expect(within(dialog).queryByRole("button", MARK)).not.toBeInTheDocument();
  });

  it("tells of a browser that did not open in the line of the artists", async () => {
    const dialog = await open(cued(), () => Promise.reject(new Error("x")));

    await userEvent.click(within(dialog).getByRole("button", MARK));

    expect(await within(dialog).findByRole("alert")).toHaveTextContent("The browser did not open");
    expect(dialog.querySelector(".sleeve-back__artist")).toHaveClass("error-text");
  });

  it("moves that line when it does not fit, so it can be read whole, and not the artists", async () => {
    // The heading holds 140 art px, and the text takes about 160 at 2x and 4x.
    restoreMotion();
    const wide = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({ width: 160 } as DOMRect);
    try {
      const dialog = await open(cued(), () => Promise.reject(new Error("x")));
      expect(dialog.querySelector(".sleeve-back__artist")).toHaveAttribute("data-state", "ellipsis");

      await userEvent.click(within(dialog).getByRole("button", MARK));

      await within(dialog).findByRole("alert");
      expect(dialog.querySelector(".sleeve-back__artist")).toHaveAttribute("data-state", "moving");
    } finally {
      wide.mockRestore();
    }
  });
});
