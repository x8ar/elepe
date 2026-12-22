import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { paginate } from "../../components/paging";
import {
  TextMetricsContext,
  textMetricsValue,
  type TextMetricsValue,
} from "../window/TextMetricsContext";
import {
  stateFromAnswers,
  type HeardAlbumEntry,
  type HistoryViewState,
  type PlayEntry,
  type Problem,
} from "./historyState";
import { textMetrics, type Face } from "../window/textMetrics";
import { HistoryView } from "./HistoryView";

const album = (n: number, over: Partial<HeardAlbumEntry> = {}): HeardAlbumEntry => ({
  key: `album-${n}`,
  title: `Album ${String(n).padStart(2, "0")}`,
  artists: "Artist",
  at: "2026-10-08T12:00:00.000Z",
  when: "Oct 8, 2026",
  short: "Oct 8",
  ...over,
});

const play = (n: number, over: Partial<PlayEntry> = {}): PlayEntry => ({
  key: `play-${n}`,
  title: `Track ${String(n).padStart(2, "0")}`,
  artists: "Artist",
  at: "2026-12-12T15:04:05.000Z",
  when: "Dec 12, 2026, 3:04 PM",
  short: "15:04",
  ...over,
});

const range = <T,>(count: number, make: (n: number) => T): T[] =>
  Array.from({ length: count }, (_, n) => make(n));

const ready = (
  albums: HeardAlbumEntry[],
  plays: PlayEntry[],
  problem: Problem | null = null,
): HistoryViewState => ({ kind: "ready", albums, plays, problem });

/** The history at one scale and face, with a way to change either or the data. */
function setup(state: HistoryViewState, value: TextMetricsValue = textMetricsValue(2, "pixel")) {
  const onRetry = vi.fn();
  const tree = (s: HistoryViewState, v: TextMetricsValue) => (
    <TextMetricsContext.Provider value={v}>
      <HistoryView state={s} onRetry={onRetry} />
    </TextMetricsContext.Provider>
  );
  const view = render(tree(state, value));
  return {
    onRetry,
    update: (s: HistoryViewState, v: TextMetricsValue = value) => view.rerender(tree(s, v)),
  };
}

/** What each entry on the page says, in order (the full text is the line's name). */
function shown(): string[] {
  return screen
    .queryAllByRole("listitem")
    .map((item) => within(item).getByRole("group").getAttribute("aria-label") ?? "");
}

const titlesOf = (names: string[]) => names.map((name) => name.split(" - ")[0]);

describe("HistoryView paging", () => {
  it("a page renders exactly the entries paginate returns", () => {
    // The 2x pixel face: line 14, key 18, entry 16, gap 2; the capacity is
    // 223 - 18 - 14 - 18 - 6 = 167 (R3-7) and a heading takes a line.
    const albums = range(3, (n) => album(n));
    const plays = range(20, (n) => play(n));
    setup(ready(albums, plays));

    const pages = paginate(
      [
        { key: "albums", items: albums },
        { key: "plays", items: plays },
      ],
      167,
      { heading: 14, row: 16 },
    );
    const first = pages[0]!.flatMap((group) => group.items.map((entry) => entry.title));
    expect(titlesOf(shown())).toEqual(first);
    // Computed by hand: three albums, then five plays fit under the second heading (167 - 62 - 14 = 91, 5 x 16 = 80).
    expect(first).toEqual(["Album 00", "Album 01", "Album 02", "Track 00", "Track 01", "Track 02", "Track 03", "Track 04"]);
  });

  it("shows a group's heading on each page it has entries on", async () => {
    const user = userEvent.setup();
    setup(ready(range(3, (n) => album(n)), range(20, (n) => play(n))));

    expect(screen.getByRole("heading", { name: "Heard in full" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Recently played" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Next page" }));

    expect(screen.queryByRole("heading", { name: "Heard in full" })).not.toBeInTheDocument();
    expect(screen.getByRole("list", { name: "Recently played" })).toBeInTheDocument();
    // a page of plays alone holds a heading and nine entries (14 + 9 x 16 = 158 of 167)
    expect(titlesOf(shown())).toEqual(range(9, (n) => `Track ${String(n + 5).padStart(2, "0")}`));
  });

  it("shows Page 1 of M with M greater than 1 and the next key enabled", () => {
    setup(ready(range(3, (n) => album(n)), range(20, (n) => play(n))));

    expect(screen.getByText("Page 1 of 3")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Next page" })).not.toHaveAttribute(
      "aria-disabled",
      "true",
    );
  });

  it("next shows page 2 and announces Page 2 of 4", async () => {
    const user = userEvent.setup();
    setup(ready(range(3, (n) => album(n)), range(24, (n) => play(n))));
    expect(screen.getByText("Page 1 of 4")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Next page" }));

    const status = screen.getByText("Page 2 of 4");
    expect(status).toHaveAttribute("aria-live", "polite");
    expect(titlesOf(shown())).toEqual(range(9, (n) => `Track ${String(n + 5).padStart(2, "0")}`));
    expect(screen.getByRole("button", { name: "Previous page" })).not.toHaveAttribute(
      "aria-disabled",
      "true",
    );
  });

  it("previous is aria-disabled on page 1 and next on the last page", async () => {
    const user = userEvent.setup();
    setup(ready(range(3, (n) => album(n)), range(24, (n) => play(n))));

    expect(screen.getByRole("button", { name: "Previous page" })).toHaveAttribute(
      "aria-disabled",
      "true",
    );

    await user.click(screen.getByRole("button", { name: "Next page" }));
    await user.click(screen.getByRole("button", { name: "Next page" }));
    await user.click(screen.getByRole("button", { name: "Next page" }));

    expect(screen.getByText("Page 4 of 4")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Next page" })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
  });

  it("an empty history shows the empty state and no pager; loading and unavailable render none", () => {
    const states: HistoryViewState[] = [
      { kind: "empty" },
      { kind: "loading" },
      { kind: "unavailable", message: "The history is unavailable.", retryable: true },
    ];
    for (const state of states) {
      const { unmount } = render(
        <TextMetricsContext.Provider value={textMetricsValue(2, "pixel")}>
          <HistoryView state={state} onRetry={() => undefined} />
        </TextMetricsContext.Provider>,
      );
      expect(screen.queryByRole("button", { name: "Next page" })).not.toBeInTheDocument();
      expect(screen.queryByText(/^Page \d+ of \d+$/)).not.toBeInTheDocument();
      unmount();
    }
  });

  it("a ready history with entries has a pager, even with one page", () => {
    setup(ready([album(0)], [play(0)]));

    expect(screen.getByText("Page 1 of 1")).toBeInTheDocument();
    expect(titlesOf(shown())).toEqual(["Album 00", "Track 00"]);
  });

  it("new data, a different list of entry keys, returns to page 1", async () => {
    const user = userEvent.setup();
    const { update } = setup(ready([], range(20, (n) => play(n))));
    await user.click(screen.getByRole("button", { name: "Next page" }));
    expect(screen.getByText(/^Page 2 of/)).toBeInTheDocument();

    update(ready([], range(21, (n) => play(n))));

    expect(screen.getByText(/^Page 1 of/)).toBeInTheDocument();
  });

  it("the same entries again, as after a refresh that changed nothing, keep the page", async () => {
    const user = userEvent.setup();
    const { update } = setup(ready([], range(20, (n) => play(n))));
    await user.click(screen.getByRole("button", { name: "Next page" }));

    update(ready([], range(20, (n) => play(n)), { message: "Could not refresh.", retryable: false }));

    expect(screen.getByText(/^Page 2 of/)).toBeInTheDocument();
  });

  it("a scale or font change moves to the page holding the first entry previously shown", async () => {
    const user = userEvent.setup();
    const state = ready(range(3, (n) => album(n)), range(20, (n) => play(n)));
    const { update } = setup(state);
    await user.click(screen.getByRole("button", { name: "Next page" }));
    await user.click(screen.getByRole("button", { name: "Next page" }));
    // At 2x page 3 starts at Track 14.
    expect(titlesOf(shown())[0]).toBe("Track 14");
    expect(screen.getByText("Page 3 of 3")).toBeInTheDocument();

    // At 3x the capacity is 182 and page 2 holds Track 11 to Track 19.
    update(state, textMetricsValue(3, "pixel"));

    expect(screen.getByText("Page 2 of 2")).toBeInTheDocument();
    expect(titlesOf(shown())).toContain("Track 14");
    expect(titlesOf(shown())[0]).toBe("Track 11");

    // Back at 2x the page that holds Track 11 is page 2 (Track 05 to Track 13).
    update(state, textMetricsValue(2, "pixel"));
    expect(titlesOf(shown())).toContain("Track 11");
  });

  it("a face change moves the capacity too: the accessible line is taller", () => {
    const state = ready([], range(20, (n) => play(n)));
    setup(state, textMetricsValue(2, "accessible"));

    // 2x accessible: line 15, key 19, entry 17: capacity 223 - 19 - 15 - 19 - 6 = 164,
    // the note row and two headings leave (164 - 15 - 17 - 15) / 17 = 6 plays on page 1.
    expect(titlesOf(shown())).toHaveLength(6);
  });

  it("a problem line and its Try again key reduce the capacity by L + G and K + G", () => {
    const albums = [album(0)];
    const plays = range(20, (n) => play(n));
    // 2x pixel: capacity 167; two headings and one album leave 167 - 44 = 123, so
    // seven plays; a problem takes 16 (six plays); Try again takes 20 more (five).
    const none = render(
      <TextMetricsContext.Provider value={textMetricsValue(2, "pixel")}>
        <HistoryView state={ready(albums, plays)} onRetry={() => undefined} />
      </TextMetricsContext.Provider>,
    );
    expect(shown()).toHaveLength(8);
    none.unmount();

    const plain = render(
      <TextMetricsContext.Provider value={textMetricsValue(2, "pixel")}>
        <HistoryView
          state={ready(albums, plays, { message: "Could not refresh.", retryable: false })}
          onRetry={() => undefined}
        />
      </TextMetricsContext.Provider>,
    );
    expect(shown()).toHaveLength(7);
    plain.unmount();

    const retry = render(
      <TextMetricsContext.Provider value={textMetricsValue(2, "pixel")}>
        <HistoryView
          state={ready(albums, plays, { message: "Could not refresh.", retryable: true })}
          onRetry={() => undefined}
        />
      </TextMetricsContext.Provider>,
    );
    expect(shown()).toHaveLength(6);
    retry.unmount();
  });

  it("at 1x a page holds the three entries a 128 px capacity allows under one heading of 27 and entries of 29", async () => {
    const user = userEvent.setup();
    setup(ready(range(3, (n) => album(n)), range(3, (n) => play(n))), textMetricsValue(1, "pixel"));

    expect(screen.getByText("Page 1 of 2")).toBeInTheDocument();
    expect(shown()).toHaveLength(3);
    await user.click(screen.getByRole("button", { name: "Next page" }));
    expect(screen.getByText("Page 2 of 2")).toBeInTheDocument();
    expect(titlesOf(shown())).toEqual(["Track 00", "Track 01", "Track 02"]);
  });

  it("an entry is one line with the time apart from it, whatever the artists", () => {
    setup(ready([album(0)], [play(0, { artists: "" })]));

    const [albumItem, playItem] = screen.getAllByRole("listitem");
    expect(within(albumItem!).getByRole("group")).toHaveAttribute("aria-label", "Album 00 - Artist");
    expect(within(playItem!).getByRole("group")).toHaveAttribute("aria-label", "Track 00");
    expect(within(playItem!).getByText("15:04")).toBeInTheDocument();
  });
});

describe("HistoryView time column", () => {
  /** The width, in art pixels, the time column takes in each entry on the page. */
  const columns = () =>
    screen
      .queryAllByRole("listitem")
      .map((item) => item.querySelector<HTMLElement>(".history__when")?.style.getPropertyValue("--when"));

  /** The same, for the entries of one group (its list is named by its heading). */
  const columnsIn = (name: string) =>
    within(screen.getByRole("list", { name }))
      .getAllByRole("listitem")
      .map((item) => item.querySelector<HTMLElement>(".history__when")?.style.getPropertyValue("--when"));
  const widthOf = (text: string, scale = 2, face: Face = "pixel") =>
    String(Math.ceil(textMetrics(scale, face).width(text)));

  it("every entry of a group on a page has the same time column width", () => {
    // A date and a date with a time are not the same width, and the font's digits are not tabular.
    setup(ready([album(0), album(1, { short: "Dec 28" })], [play(0), play(1, { short: "9:04" })]));

    const albums = columnsIn("Heard in full");
    const plays = columnsIn("Recently played");
    expect([albums.length, plays.length]).toEqual([2, 2]);
    expect(albums[0]).not.toBe("");
    expect([new Set(albums).size, new Set(plays).size]).toEqual([1, 1]);
  });

  it("the heard-in-full rows of a page reserve the width of their own widest date", () => {
    setup(ready([album(0), album(1, { short: "Dec 28" })], [play(0, { short: "Dec 28, 2025" })]));

    expect(new Set(columnsIn("Heard in full"))).toEqual(new Set([widthOf("Dec 28")]));
  });

  it("the play rows reserve the width of their own widest play time", () => {
    setup(ready([album(0, { short: "Dec 28, 2025" })], [play(0), play(1, { short: "9:04" })]));

    expect(new Set(columnsIn("Recently played"))).toEqual(new Set([widthOf("15:04")]));
  });

  it("a page with a single group reserves the width of that group only", () => {
    setup(ready([], [play(0, { short: "9:04" })]));

    expect(new Set(columns())).toEqual(new Set([widthOf("9:04")]));
  });

  it("the time column width comes from the advance table and the entry still fits one line at 2x to 4x in both faces", () => {
    const widest = "Dec 28, 2025";
    for (const scale of [2, 3, 4]) {
      for (const face of ["pixel", "accessible"] as Face[]) {
        setup(
          ready([album(0)], [play(0, { short: "9:04" }), play(1, { short: widest })]),
          textMetricsValue(scale, face),
        );

        const expected = Math.ceil(textMetrics(scale, face).tabularWidth(widest));
        expect([scale, face, new Set(columnsIn("Recently played"))]).toEqual([
          scale,
          face,
          new Set([String(expected)]),
        ]);
        // The panel's inner box is 172 wide: the column, the 2 px gap and room for a title.
        expect(expected + 2).toBeLessThan(172 - 20);
        cleanup();
      }
    }
  });

  // A time is drawn with tabular figures (`.device time`): where the font has them, a narrow digit takes a wide one's room.
  it.each(["Nov 11, 2025", "Oct 30, 2000"])("the column of %s is the width it takes as drawn, at 2x to 4x in both faces", (date) => {
    for (const scale of [2, 3, 4]) {
      for (const face of ["pixel", "accessible"] as Face[]) {
        setup(ready([album(0, { short: date })], [play(0, { short: date })]), textMetricsValue(scale, face));

        const expected = String(Math.ceil(textMetrics(scale, face).tabularWidth(date)));
        expect([scale, face, columns()]).toEqual([scale, face, [expected, expected]]);
        cleanup();
      }
    }
  });

  it("gives a date of ones more room in the accessible face than its proportional width", () => {
    setup(ready([album(0, { short: "Nov 11, 2025" })], []), textMetricsValue(2, "accessible"));

    const proportional = Math.ceil(textMetrics(2, "accessible").width("Nov 11, 2025"));
    expect(Number(columns()[0])).toBeGreaterThan(proportional);
  });

  it("a page keeps the width of its own widest time, so a page of dates only gives the room back", () => {
    setup(ready([album(0)], []));

    const expected = Math.ceil(textMetrics(2, "pixel").width("Oct 8"));
    expect(new Set(columns())).toEqual(new Set([String(expected)]));
  });
});

describe("HistoryView short play times", () => {
  // Saturday 12 December 2026, mid-afternoon, in the listener's zone (UTC here).
  const TODAY = new Date("2026-12-12T16:00:00Z");
  const columnsIn = (name: string) =>
    within(screen.getByRole("list", { name }))
      .getAllByRole("listitem")
      .map((item) => item.querySelector<HTMLElement>(".history__when")?.style.getPropertyValue("--when"));
  const widthOf = (text: string) => String(Math.ceil(textMetrics(2, "pixel").width(text)));
  const played = (title: string, played_at: string) => ({ title, artists: ["Artist"], played_at });

  it("a play from today reads its time on screen and its full date and time to assistive technology", () => {
    setup(stateFromAnswers([played("Opening", "2026-12-12T12:27:00.000Z")], [], "UTC", TODAY));

    const [item] = screen.getAllByRole("listitem");
    const when = item!.querySelector<HTMLElement>(".history__when")!;
    const [drawn, spoken] = Array.from(when.querySelectorAll("span"));
    expect(drawn).toHaveAttribute("aria-hidden", "true");
    expect(drawn).toHaveTextContent(/^12:27$/);
    expect(spoken).toHaveClass("sr-only");
    expect(spoken?.textContent).toMatch(/^Dec 12, 2026, 12:27\sPM$/);
  });

  it("a page of plays from today reserves only the width of its widest time of day, which is less than the width of a date", () => {
    setup(
      stateFromAnswers(
        [
          played("Late", "2026-12-12T12:27:00.000Z"),
          played("Early", "2026-12-12T09:04:00.000Z"),
        ],
        [],
        "UTC",
        TODAY,
      ),
    );

    const widest = Math.max(Number(widthOf("12:27")), Number(widthOf("9:04")));
    expect(new Set(columnsIn("Recently played"))).toEqual(new Set([String(widest)]));
    expect(widest).toBeLessThan(Number(widthOf("Dec 28")));
  });

  it("plays from today, an earlier day and an earlier year read in their short forms and the column takes the widest", () => {
    setup(
      stateFromAnswers(
        [
          played("Today", "2026-12-12T12:27:00.000Z"),
          played("Earlier day", "2026-12-11T12:27:00.000Z"),
          played("Earlier year", "2025-12-12T12:27:00.000Z"),
        ],
        [],
        "UTC",
        TODAY,
      ),
    );

    expect(screen.getByText("12:27")).toBeInTheDocument();
    expect(screen.getByText("Dec 11")).toBeInTheDocument();
    expect(screen.getByText("Dec 12, 2025")).toBeInTheDocument();
    expect(new Set(columnsIn("Recently played"))).toEqual(new Set([widthOf("Dec 12, 2025")]));
  });
});
