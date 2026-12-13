import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import type { PaletteSource } from "./label/coverPalette";
import {
  TextMetricsContext,
  textMetricsValue,
  type TextMetricsValue,
} from "../window/TextMetricsContext";
import { textMetrics, type Face } from "../window/textMetrics";
import { bottomRegion } from "./sleeveBackLayout";
import { fourSides, reduceMotion, restoreMotion, sides, snapshot, twoSides } from "./testFixtures";
import { TurntableView } from "./TurntableView";
import type { AlbumSidesView, TurntableSnapshot, TurntableViewState } from "./turntableState";

beforeEach(reduceMotion);
afterEach(restoreMotion);

const OPEN = { name: "Open the back of the sleeve" };
const COLOURS = ["#303d2b", "#ccd4c8", "#948a6c"];
const known: PaletteSource = {
  palette: async () => ({ colors: COLOURS, monochrome: false }),
  peek: () => ({ colors: COLOURS, monochrome: false }),
};

const record = (over: Partial<TurntableSnapshot>, on: AlbumSidesView = twoSides): TurntableViewState => ({
  kind: "record",
  snapshot: snapshot(over),
  at: 0,
  sides: on,
  notice: null,
});
const cued = (on?: AlbumSidesView) => record({ phase: "cued", track: null, track_ms: null, side_ms: null }, on);
const needleUp = (on?: AlbumSidesView) =>
  record({ phase: "needle_up", track: 1, track_ms: 20_000, side_ms: 320_000 }, on);

function open(state: TurntableViewState, value: TextMetricsValue = textMetricsValue(3, "pixel")) {
  const on = { onDrop: vi.fn(), onChooseSide: vi.fn(), onChooseTrack: vi.fn(), onLift: vi.fn(), onFlip: vi.fn(), onEject: vi.fn() };
  const view = render(
    <TextMetricsContext.Provider value={value}>
      <TurntableView state={state} now={0} paletteSource={known} {...on} />
    </TextMetricsContext.Provider>,
  );
  return { ...on, ...view };
}

const dialog = () => screen.getByRole("dialog", { name: "Back of the sleeve" });
const placedRect = (element: HTMLElement) =>
  Object.fromEntries(
    (["x", "y", "w", "h"] as const).map((key) => [key, Number(element.style.getPropertyValue(`--${key}`))]),
  );

describe("the sleeve back card (variant C)", () => {
  it("the card is mist 180 x 168 at (10, 64) with the border, the shadow and the three-colour band", async () => {
    const user = userEvent.setup();
    open(cued());
    await user.click(screen.getByRole("button", OPEN));

    expect(placedRect(dialog())).toEqual({ x: 10, y: 64, w: 180, h: 168 });
    const band = dialog().querySelector(".sleeve-back__band")!;
    expect([...band.children].map((part) => (part as HTMLElement).style.background)).toEqual(
      COLOURS.map((colour) => colour.replace(/^#(..)(..)(..)$/, (_, r, g, b) => `rgb(${parseInt(r, 16)}, ${parseInt(g, 16)}, ${parseInt(b, 16)})`)),
    );
    expect(band).toHaveAttribute("aria-hidden", "true");
  });

  it("the header shows the 28 px label disc, then title and artist", async () => {
    const user = userEvent.setup();
    open(cued());
    await user.click(screen.getByRole("button", OPEN));

    const header = dialog().querySelector(".sleeve-back__header")!;
    const [disc, text] = [...header.children];
    expect(disc).toHaveClass("sleeve-back__disc");
    expect(disc!.querySelector("svg.center-label")).not.toBeNull();
    expect(text).toHaveClass("sleeve-back__heading");
    expect(within(text as HTMLElement).getAllByRole("group").map((line) => line.getAttribute("aria-label"))).toEqual([
      "Alpha",
      "First Artist, Second Artist",
    ]);
  });

  it("only one side shows and each side key keeps the aria-label \"Side A 21:34\"", async () => {
    const user = userEvent.setup();
    const long: AlbumSidesView = {
      ...fourSides,
      sides: fourSides.sides.map((side) => ({ ...side, duration_ms: 1_294_000 })),
    };
    open(cued(long));
    await user.click(screen.getByRole("button", OPEN));

    expect(within(dialog()).getAllByRole("list")).toHaveLength(1);
    expect(screen.getByRole("list", { name: "Tracks on side A" })).toBeInTheDocument();
    for (const letter of ["A", "B", "C", "D"]) {
      expect(screen.getByRole("button", { name: `Side ${letter} 21:34` })).toHaveTextContent(new RegExp(`^${letter}$`));
    }
  });

  it.each<[Face, number[]]>([
    ["pixel", [2, 5, 2]],
    ["accessible", [2, 4, 2]],
  ])("the header rows reduce the tracks per page, pinned at 2x to 4x in the %s face", async (face, expected) => {
    const long: AlbumSidesView = {
      ...sides,
      sides: [
        {
          label: "A",
          disc: 1,
          blank: false,
          duration_ms: 24 * 180_000,
          tracks: Array.from({ length: 24 }, (_, n) => ({ title: `Track ${n + 1}`, duration_ms: 180_000 })),
        },
        sides.sides[1]!,
      ],
    };
    const shown: number[] = [];
    for (const scale of [2, 3, 4]) {
      const user = userEvent.setup();
      const { unmount } = open(cued(long), textMetricsValue(scale, face));
      await user.click(screen.getByRole("button", OPEN));
      shown.push(within(screen.getByRole("list", { name: "Tracks on side A" })).getAllByRole("listitem").length);
      unmount();
    }

    expect(shown).toEqual(expected);
  });

  it("asking a question does not move the track list: the bottom region keeps its height", async () => {
    const user = userEvent.setup();
    open(needleUp(fourSides), textMetricsValue(3, "pixel"));
    await user.click(screen.getByRole("button", OPEN));
    const reserved = String(bottomRegion(textMetrics(3, "pixel")));
    const list = screen.getByRole("list", { name: "Tracks on side A" });
    expect(dialog().style.getPropertyValue("--bottom-height")).toBe(reserved);

    // A question about a track leaves the list as it is; one about a side shows that side's own.
    await user.click(within(list).getByRole("button", { name: /A two/ }));
    expect(screen.getByRole("list", { name: "Tracks on side A" })).toBe(list);
    expect(dialog().style.getPropertyValue("--bottom-height")).toBe(reserved);

    await user.click(screen.getByRole("button", { name: "Cancel" }));
    await user.click(screen.getByRole("button", { name: "Side C 10:00" }));
    expect(screen.getByRole("list", { name: "Tracks on side C" })).toBeInTheDocument();
    expect(dialog().style.getPropertyValue("--bottom-height")).toBe(reserved);
  });

  it("while the side question is asked the list shows the tracks of the side asked for", async () => {
    const user = userEvent.setup();
    open(needleUp(fourSides));
    await user.click(screen.getByRole("button", OPEN));
    expect(within(screen.getByRole("list", { name: "Tracks on side A" })).getAllByRole("button")).toHaveLength(2);

    await user.click(screen.getByRole("button", { name: "Side C 10:00" }));

    expect(screen.queryByRole("list", { name: "Tracks on side A" })).toBeNull();
    const preview = screen.getByRole("list", { name: "Tracks on side C" });
    expect(within(preview).getAllByRole("listitem").map((item) => item.textContent)).toEqual([
      "C one5:00",
      "C two5:00",
    ]);
    // A preview is to read, not to choose from: a track pressed while asking would be a second question.
    expect(within(preview).queryByRole("button")).toBeNull();
  });

  it("the question rows and the pending side heading name the same side", async () => {
    const user = userEvent.setup();
    open(needleUp(fourSides));
    await user.click(screen.getByRole("button", OPEN));

    for (const [key, letter] of [["Side B 10:00", "B"], ["Side D 10:00", "D"]] as const) {
      await user.click(screen.getByRole("button", { name: key }));
      const asked = screen.getByRole("group", { name: "Confirm the choice" });
      const rows = within(asked).getAllByRole("group").map((row) => row.getAttribute("aria-label"));
      expect(rows[0]).toBe(`Put side ${letter} on the platter?`);
      expect(within(dialog()).getByRole("heading", { name: `Tracks on side ${letter}` })).toBeInTheDocument();
      expect(screen.getByRole("list", { name: `Tracks on side ${letter}` })).toBeInTheDocument();
      await user.click(screen.getByRole("button", { name: "Cancel" }));
    }
  });

  it("Cancel returns the list to the current side", async () => {
    const user = userEvent.setup();
    const { onChooseSide } = open(needleUp(fourSides));
    await user.click(screen.getByRole("button", OPEN));
    await user.click(screen.getByRole("button", { name: "Side C 10:00" }));

    await user.click(screen.getByRole("button", { name: "Cancel" }));

    const list = screen.getByRole("list", { name: "Tracks on side A" });
    expect(within(list).getAllByRole("button")).toHaveLength(2);
    expect(screen.queryByRole("list", { name: "Tracks on side C" })).toBeNull();
    expect(screen.queryByRole("group", { name: "Confirm the choice" })).toBeNull();
    expect(onChooseSide).not.toHaveBeenCalled();
  });

  it("Escape cancels the question and puts the list back too", async () => {
    const user = userEvent.setup();
    open(needleUp(fourSides));
    await user.click(screen.getByRole("button", OPEN));
    await user.click(screen.getByRole("button", { name: "Side C 10:00" }));

    await user.keyboard("{Escape}");

    expect(screen.getByRole("list", { name: "Tracks on side A" })).toBeInTheDocument();
    expect(dialog()).toBeInTheDocument();
  });

  it("confirming plays the side that was previewed", async () => {
    const user = userEvent.setup();
    const { onChooseSide } = open(needleUp(fourSides));
    await user.click(screen.getByRole("button", OPEN));
    await user.click(screen.getByRole("button", { name: "Side D 10:00" }));
    expect(screen.getByRole("list", { name: "Tracks on side D" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Confirm" }));

    expect(onChooseSide).toHaveBeenCalledTimes(1);
    expect(onChooseSide).toHaveBeenCalledWith(3);
  });

  it("cued: a side key puts the side on with no question", async () => {
    const user = userEvent.setup();
    const { onChooseSide } = open(cued(fourSides));
    await user.click(screen.getByRole("button", OPEN));

    await user.click(screen.getByRole("button", { name: "Side C 10:00" }));

    expect(onChooseSide).toHaveBeenCalledWith(2);
    expect(screen.queryByRole("group", { name: "Confirm the choice" })).toBeNull();
    expect(screen.queryByRole("list", { name: "Tracks on side C" })).toBeNull();
  });

  it("a question about a track keeps the list of the side on the platter", async () => {
    const user = userEvent.setup();
    open(needleUp(fourSides));
    await user.click(screen.getByRole("button", OPEN));

    await user.click(within(screen.getByRole("list", { name: "Tracks on side A" })).getByRole("button", { name: /A two/ }));

    expect(screen.getByRole("list", { name: "Tracks on side A" })).toBeInTheDocument();
    expect(within(screen.getByRole("group", { name: "Confirm the choice" })).getAllByRole("group")[0]).toHaveAttribute(
      "aria-label",
      "Move the needle to “A two”?",
    );
  });

  it("the confirmation is two static rows with no marquee and no pause key, and Confirm comes before any other key in Tab order", async () => {
    const user = userEvent.setup();
    const { onChooseSide } = open(needleUp(fourSides));
    await user.click(screen.getByRole("button", OPEN));

    await user.click(screen.getByRole("button", { name: "Side C 10:00" }));

    const asked = screen.getByRole("group", { name: "Confirm the choice" });
    const rows = within(asked).getAllByRole("group").map((row) => row.getAttribute("aria-label"));
    expect(rows).toEqual(["Put side C on the platter?", "You lose your place."]);
    for (const row of asked.querySelectorAll(".marquee")) expect(row.getAttribute("data-state")).not.toBe("moving");
    expect(within(dialog()).queryByRole("button", { name: /pause|resume the title/i })).toBeNull();
    expect(asked.querySelector(".marquee__hold")).toBeNull();

    await user.tab();
    expect(screen.getByRole("button", { name: "Confirm" })).toHaveFocus();
    await user.keyboard("{Enter}");
    expect(onChooseSide).toHaveBeenCalledWith(2);
  });

  it("a question about a track with a long title runs no marquee: its first row is a clipped line, never a moving one", async () => {
    const user = userEvent.setup();
    const long: AlbumSidesView = {
      ...fourSides,
      sides: fourSides.sides.map((side, index) =>
        index === 0
          ? {
              ...side,
              tracks: [
                side.tracks[0]!,
                { title: "A track whose title is far too long to fit one row of the card at any scale", duration_ms: 300_000 },
              ],
            }
          : side,
      ),
    };
    open(needleUp(long), textMetricsValue(2, "pixel"));
    await user.click(screen.getByRole("button", OPEN));

    await user.click(within(screen.getByRole("list", { name: "Tracks on side A" })).getByRole("button", { name: /far too long/ }));

    const asked = screen.getByRole("group", { name: "Confirm the choice" });
    const [first, second] = within(asked).getAllByRole("group");
    expect(first).toHaveAttribute("aria-label", expect.stringMatching(/^Move the needle to “A track whose title/));
    expect(second).toHaveAttribute("aria-label", "You lose your place.");
    expect(asked.querySelectorAll(".marquee").length).toBe(2);
    for (const row of asked.querySelectorAll(".marquee")) expect(row.getAttribute("data-state")).not.toBe("moving");
    expect(asked.querySelector(".marquee__hold")).toBeNull();
  });
});
