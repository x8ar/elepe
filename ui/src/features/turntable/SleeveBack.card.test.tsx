import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { labelFor } from "./label/archetypes";
import type { PaletteSource } from "./label/coverPalette";
import { CenterLabel } from "./scene/CenterLabel";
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
  palette: async () => ({ colors: COLOURS, monochrome: false, families: 1 }),
  peek: () => ({ colors: COLOURS, monochrome: false, families: 1 }),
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

function open(
  state: TurntableViewState,
  value: TextMetricsValue = textMetricsValue(3, "pixel"),
  paletteSource: PaletteSource = known,
) {
  const on = { onDrop: vi.fn(), onChooseSide: vi.fn(), onChooseTrack: vi.fn(), onLift: vi.fn(), onFlip: vi.fn(), onEject: vi.fn() };
  const view = render(
    <TextMetricsContext.Provider value={value}>
      <TurntableView state={state} now={0} paletteSource={paletteSource} {...on} />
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

  it("the label on the card is the same print as the one on the deck, wear included, and the band has no wear", async () => {
    // A monochrome palette gives mono, a round design, which is worn.
    const colours = ["#c8281e", "#7c0000"];
    const palette = { colors: colours, monochrome: true, families: 1 };
    const mono: PaletteSource = { palette: async () => palette, peek: () => palette };
    const user = userEvent.setup();
    open(cued(), textMetricsValue(3, "pixel"), mono);
    await user.click(screen.getByRole("button", OPEN));
    // The deck draws `CenterLabel` from the same album id, cover and source (the scene is not part of `TurntableView`).
    const deck = render(<CenterLabel albumId={twoSides.album_id} imageUrl={twoSides.image_url} source={mono} />);

    const card = dialog().querySelector(".sleeve-back__disc svg.center-label")!;
    await waitFor(() => expect(card).toHaveAttribute("data-archetype", "mono"));
    await waitFor(() => expect(deck.container.querySelector("svg")).toHaveAttribute("data-archetype", "mono"));

    // The disc and the line, and the grains after them: the same shapes in both places, as `labelFor` gives them.
    const label = labelFor(twoSides.album_id, palette);
    expect(card.querySelectorAll("svg > circle, svg > polygon")).toHaveLength(label.shapes.length);
    expect(card.querySelectorAll("g circle")).toHaveLength(label.wear.flatMap((group) => group.grains).length);
    expect(card.innerHTML).toBe(deck.container.querySelector("svg")!.innerHTML);
    // The band is the palette's colours in order, as flat swatches: no shape, so no wear.
    const band = dialog().querySelector(".sleeve-back__band")!;
    expect(band.children).toHaveLength(colours.length);
    expect(band.querySelectorAll("svg, circle, polygon")).toHaveLength(0);
  });

  // Pin, green from the start: the back of the sleeve prints record 1 whichever record is on the platter (R4-7).
  it("the sleeve back prints record 1, even when a side of the second record is on the platter", async () => {
    const user = userEvent.setup();
    open(record({ phase: "cued", side: 2, track: null, track_ms: null, side_ms: null }, fourSides));
    await user.click(screen.getByRole("button", OPEN));
    const card = dialog().querySelector(".sleeve-back__disc svg.center-label")!;
    const [first, second] = [
      render(<CenterLabel albumId={fourSides.album_id} imageUrl={fourSides.image_url} source={known} />),
      render(<CenterLabel albumId={fourSides.album_id} imageUrl={fourSides.image_url} source={known} record={2} />),
    ];
    await waitFor(() => expect(card).not.toHaveAttribute("data-archetype", "plain"));
    await waitFor(() => expect(second.container.querySelector("svg")).not.toHaveAttribute("data-archetype", "plain"));
    await waitFor(() => expect(first.container.querySelector("svg")).not.toHaveAttribute("data-archetype", "plain"));

    expect(second.container.querySelector("svg")!.innerHTML).not.toBe(first.container.querySelector("svg")!.innerHTML);
    expect(card.innerHTML).toBe(first.container.querySelector("svg")!.innerHTML);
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
      "C one 5:00",
      "C two 5:00",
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

  it("the confirmation is two static rows with no marquee and no pause key, and Cancel comes before any other key in Tab order (R5-12)", async () => {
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
    expect(screen.getByRole("button", { name: "Cancel" })).toHaveFocus();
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

// A side B of 24 tracks, asked for while side A (three tracks) is on the platter with the needle up.
const track = (title: string) => ({ title, duration_ms: 180_000 });
const bTracks = Array.from({ length: 24 }, (_, n) => track(`B ${String(n + 1).padStart(2, "0")}`));
const pagedSides: AlbumSidesView = {
  ...sides,
  title: "Paged",
  sides: [
    sides.sides[0]!,
    { label: "B", disc: 1, blank: false, duration_ms: 24 * 180_000, tracks: bTracks },
  ],
};

/** The titles on the page of the list shown, in order. */
const titles = () =>
  within(screen.getByRole("list", { name: /^Tracks on side/ }))
    .getAllByRole("listitem")
    .map((item) => within(item).getByRole("group").getAttribute("aria-label"));

const asked = () => screen.getByRole("group", { name: "Confirm the choice" });
const keysOf = (group: HTMLElement) => within(group).getAllByRole("button").map((key) => key.getAttribute("aria-label") ?? key.textContent);

async function askForB(value: TextMetricsValue) {
  const user = userEvent.setup();
  const view = open(needleUp(pagedSides), value);
  await user.click(screen.getByRole("button", OPEN));
  await user.click(screen.getByRole("button", { name: /^Side B/ }));
  return { user, ...view };
}

describe("the paged side question (G3 round 2, R2-2)", () => {
  it.each<[string, TextMetricsValue, number, string[]]>([
    ["2x pixel", textMetricsValue(2, "pixel"), 12, ["B 01", "B 02"]],
    ["3x pixel", textMetricsValue(3, "pixel"), 5, ["B 01", "B 02", "B 03", "B 04", "B 05"]],
    ["3x accessible", textMetricsValue(3, "accessible"), 6, ["B 01", "B 02", "B 03", "B 04"]],
  ])("the question shows the first page of the side asked for and pages it with its own keys at %s", async (_name, value, pages, first) => {
    const { user } = await askForB(value);

    expect(screen.getByRole("list", { name: "Tracks on side B" })).toBeInTheDocument();
    expect(titles()).toEqual(first);
    const seen = [...titles()];
    for (let page = 2; page <= pages; page++) {
      await user.click(screen.getByRole("button", { name: "Next page" }));
      expect(screen.getByText(`Page ${page} of ${pages}`)).toBeInTheDocument();
      seen.push(...titles());
    }
    // every track of the side asked for was reached, in order, and the question stayed asked
    expect(seen).toEqual(bTracks.map((entry) => entry.title));
    expect(within(asked()).getAllByRole("group")[0]).toHaveAttribute("aria-label", "Put side B on the platter?");
  });

  it("the question's keys are Previous page, Next page, Cancel and Confirm, in that order, after the question rows (R5-12)", async () => {
    await askForB(textMetricsValue(2, "pixel"));

    expect(keysOf(asked())).toEqual(["Previous page", "Next page", "Cancel", "Confirm"]);
    expect(asked().firstElementChild!.tagName).toBe("P");
    expect(asked().querySelector(".turntable__keys")!.previousElementSibling).toBe(asked().firstElementChild);
    expect(within(asked()).getByRole("button", { name: "Previous page" }).textContent).toBe("<");
    expect(within(asked()).getByRole("button", { name: "Next page" }).textContent).toBe(">");
  });

  it("the position is announced and not drawn: Page 2 of 12 is in an sr-only polite status and in no visible text", async () => {
    const { user } = await askForB(textMetricsValue(2, "pixel"));
    const status = within(asked()).getByText("Page 1 of 12");

    expect(status).toHaveClass("sr-only");
    expect(status).toHaveAttribute("aria-live", "polite");
    expect(status).toHaveAttribute("aria-atomic", "true");
    await user.click(screen.getByRole("button", { name: "Next page" }));

    expect(within(asked()).getByText("Page 2 of 12")).toBe(status);
    expect(dialog().querySelectorAll(".pager__status")).toHaveLength(0);
    const drawn = [...dialog().querySelectorAll("*")].filter(
      (element) => !element.closest(".sr-only") && element.children.length === 0 && /Page \d+ of \d+/.test(element.textContent ?? ""),
    );
    expect(drawn).toHaveLength(0);
  });

  it("Previous page is aria-disabled on the first page and Next page on the last, both keep focus and an activation changes nothing", async () => {
    const { user } = await askForB(textMetricsValue(3, "pixel"));
    const previous = screen.getByRole("button", { name: "Previous page" });
    const next = screen.getByRole("button", { name: "Next page" });

    expect(previous).toHaveAttribute("aria-disabled", "true");
    expect(next).toHaveAttribute("aria-disabled", "false");
    previous.focus();
    await user.keyboard("{Enter}");
    expect(titles()[0]).toBe("B 01");
    expect(previous).toHaveFocus();

    for (let page = 1; page < 5; page++) await user.click(next);
    expect(titles()).toEqual(["B 21", "B 22", "B 23", "B 24"]);
    expect(next).toHaveAttribute("aria-disabled", "true");
    expect(previous).toHaveAttribute("aria-disabled", "false");
    next.focus();
    await user.keyboard("{Enter}");
    expect(titles()).toEqual(["B 21", "B 22", "B 23", "B 24"]);
    expect(next).toHaveFocus();
  });

  it("a side that fits one page asks with Cancel and Confirm only, and one Tab from the question reaches Cancel (R5-12)", async () => {
    const user = userEvent.setup();
    open(needleUp(fourSides), textMetricsValue(3, "pixel"));
    await user.click(screen.getByRole("button", OPEN));
    await user.click(screen.getByRole("button", { name: "Side C 10:00" }));

    expect(keysOf(asked())).toEqual(["Cancel", "Confirm"]);
    expect(within(asked()).queryByRole("button", { name: /page/i })).toBeNull();
    await user.tab();
    expect(screen.getByRole("button", { name: "Cancel" })).toHaveFocus();
  });

  it("a new question starts on the first page, and so does asking again after Cancel", async () => {
    const { user } = await askForB(textMetricsValue(2, "pixel"));
    await user.click(screen.getByRole("button", { name: "Next page" }));
    await user.click(screen.getByRole("button", { name: "Next page" }));
    expect(titles()).toEqual(["B 05", "B 06"]);

    // asking again with the question still open starts over
    await user.click(screen.getByRole("button", { name: /^Side B/ }));
    expect(titles()).toEqual(["B 01", "B 02"]);

    await user.click(screen.getByRole("button", { name: "Next page" }));
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    await user.click(screen.getByRole("button", { name: /^Side B/ }));
    expect(titles()).toEqual(["B 01", "B 02"]);
    expect(screen.getByText("Page 1 of 12")).toBeInTheDocument();
  });

  it("Cancel and Escape put the tracks of the side on the platter back on the page they were on", async () => {
    const { user } = await askForB(textMetricsValue(2, "pixel"));
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    // side A has three tracks, two to a page: the needle was lifted on the second, on page 1
    expect(titles()).toEqual(["Opening", "Middle"]);
    await user.click(screen.getByRole("button", { name: "Next page" }));
    expect(titles()).toEqual(["Closing"]);

    for (const leave of ["Cancel", "Escape"]) {
      await user.click(screen.getByRole("button", { name: /^Side B/ }));
      await user.click(screen.getByRole("button", { name: "Next page" }));
      await user.click(screen.getByRole("button", { name: "Next page" }));
      expect(screen.getByRole("list", { name: "Tracks on side B" })).toBeInTheDocument();

      if (leave === "Cancel") await user.click(screen.getByRole("button", { name: "Cancel" }));
      else await user.keyboard("{Escape}");

      expect(screen.getByRole("list", { name: "Tracks on side A" })).toBeInTheDocument();
      expect(titles()).toEqual(["Closing"]);
      expect(screen.getByText("Page 2 of 2")).toBeInTheDocument();
    }
  });

  it("Confirm after paging sends the side asked for, whatever page is shown", async () => {
    const { user, onChooseSide } = await askForB(textMetricsValue(2, "pixel"));
    for (let page = 1; page < 7; page++) await user.click(screen.getByRole("button", { name: "Next page" }));
    expect(titles()).toEqual(["B 13", "B 14"]);

    await user.click(screen.getByRole("button", { name: "Confirm" }));

    expect(onChooseSide).toHaveBeenCalledTimes(1);
    expect(onChooseSide).toHaveBeenCalledWith(1);
  });

  it("a paged question keeps --bottom-height and does not move the list", async () => {
    const { user } = await askForB(textMetricsValue(2, "pixel"));
    const reserved = String(bottomRegion(textMetrics(2, "pixel")));
    const list = screen.getByRole("list", { name: "Tracks on side B" });
    const region = list.closest(".pager-region");

    expect(dialog().style.getPropertyValue("--bottom-height")).toBe(reserved);
    await user.click(screen.getByRole("button", { name: "Next page" }));

    expect(screen.getByRole("list", { name: "Tracks on side B" })).toBe(list);
    expect(list.closest(".pager-region")).toBe(region);
    expect(region).toContainElement(asked());
    expect(dialog().style.getPropertyValue("--bottom-height")).toBe(reserved);
  });

  it("a question about a track on a long side pages the side on the platter with the same keys, and Cancel leaves the list on the page reached", async () => {
    const user = userEvent.setup();
    const longA: AlbumSidesView = {
      ...sides,
      title: "Long",
      sides: [{ label: "A", disc: 1, blank: false, duration_ms: 24 * 180_000, tracks: Array.from({ length: 24 }, (_, n) => track(`T ${String(n + 1).padStart(2, "0")}`)) }, sides.sides[1]!],
    };
    const { onChooseTrack } = open(needleUp(longA), textMetricsValue(3, "pixel"));
    await user.click(screen.getByRole("button", OPEN));

    await user.click(screen.getByRole("button", { name: /^T 03/ }));
    expect(keysOf(asked())).toEqual(["Previous page", "Next page", "Cancel", "Confirm"]);
    await user.click(screen.getByRole("button", { name: "Next page" }));

    expect(titles()).toEqual(["T 06", "T 07", "T 08", "T 09", "T 10"]);
    expect(within(asked()).getAllByRole("group")[0]).toHaveAttribute("aria-label", "Move the needle to “T 03”?");
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(titles()).toEqual(["T 06", "T 07", "T 08", "T 09", "T 10"]);
    expect(screen.queryByRole("group", { name: "Confirm the choice" })).toBeNull();

    await user.click(screen.getByRole("button", { name: /^T 07/ }));
    await user.click(screen.getByRole("button", { name: "Previous page" }));
    await user.click(screen.getByRole("button", { name: "Confirm" }));
    expect(onChooseTrack).toHaveBeenCalledWith(6);
  });

  it("the vocabulary check passes on the paged question: the paging keys are Previous page and Next page, with no queue or playlist", async () => {
    const { container } = await askForB(textMetricsValue(2, "pixel"));

    const text = [
      container.textContent ?? "",
      ...[...container.querySelectorAll("[aria-label]")].map((element) => element.getAttribute("aria-label")),
    ].join("\n");
    expect(text).toContain("Previous page");
    expect(text).toContain("Next page");
    expect(text).toContain("You lose your place.");
    expect(text).not.toMatch(/playlist|queue/i);
  });
});

