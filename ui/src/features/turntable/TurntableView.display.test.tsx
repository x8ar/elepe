import { render, screen, within } from "@testing-library/react";
import type { ComponentProps } from "react";

import { TextMetricsContext, textMetricsValue } from "../window/TextMetricsContext";
import { layers } from "./scene/layout";
import { fourSides, snapshot, twoSides } from "./testFixtures";
import { TurntableView } from "./TurntableView";
import { describeFault, type TurntableViewState } from "./turntableState";

type RecordState = Extract<TurntableViewState, { kind: "record" }>;

const record = (over: Partial<RecordState["snapshot"]>, sides = fourSides): RecordState => ({
  kind: "record",
  snapshot: snapshot(over),
  at: 0,
  sides,
  notice: null,
});

const states: [string, RecordState][] = [
  ["Cued", record({ phase: "cued", track: null, track_ms: null, side_ms: null })],
  ["NeedleUp", record({ phase: "needle_up", track: 1, track_ms: 20_000, side_ms: 320_000 })],
  ["Playing", record({})],
  ["Runout", record({ phase: "runout", side: 0, track: 2 }, twoSides)],
];

describe("the display keeps the title and the notices, and no time", () => {
  it.each(states)("holds no track list in %s", (_name, state) => {
    const { container } = render(
      <TurntableView
        state={state}
        now={0}
        onDrop={vi.fn()}
        onChooseSide={vi.fn()}
        onChooseTrack={vi.fn()}
        onLift={vi.fn()}
        onFlip={vi.fn()}
        onEject={vi.fn()}
      />,
    );
    const display = container.querySelector<HTMLElement>(".display")!;
    const inside = within(display);

    expect(inside.queryAllByRole("list")).toEqual([]);
    expect(inside.queryAllByRole("listitem")).toEqual([]);
    expect(inside.queryByRole("group", { name: /disc/i })).toBeNull();
    expect(inside.queryAllByRole("button")).toEqual([]);
    // The record's own title stays (the track title while playing); the sides and tracks
    // are on the back of the sleeve.
    expect(inside.getAllByRole("group")[0]).toHaveAttribute(
      "aria-label",
      expect.stringContaining(state.snapshot.phase === "playing" ? "A one" : state.sides!.title),
    );
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

const noop = {
  onDrop: vi.fn(),
  onChooseSide: vi.fn(),
  onChooseTrack: vi.fn(),
  onLift: vi.fn(),
  onFlip: vi.fn(),
  onEject: vi.fn(),
};

function show(
  state: TurntableViewState,
  extra: Partial<ComponentProps<typeof TurntableView>> = {},
  metrics = textMetricsValue(3, "pixel"),
) {
  return render(
    <TextMetricsContext.Provider value={metrics}>
      <TurntableView state={state} now={0} {...noop} {...extra} />
    </TextMetricsContext.Provider>,
  );
}

const display = (container: HTMLElement) => container.querySelector<HTMLElement>(".display")!;
const rows = (container: HTMLElement) => [...container.querySelectorAll(".display__row")];

describe("the two rows of the display", () => {
  const everyState: [string, TurntableViewState][] = [
    ["loading", { kind: "loading" }],
    ["idle", { kind: "idle", notice: null }],
    ["stopped", { kind: "stopped", message: "The turntable has stopped." }],
    ...states,
  ];

  it.each(everyState)("holds exactly two rows in %s", (_name, state) => {
    const { container } = show(state);

    expect(rows(container)).toHaveLength(2);
  });

  it("holds exactly two rows when a fault or a volume failure takes the second", () => {
    const fault = record({ fault: "no_device" });
    const { container } = show(fault, { volumeFault: "rate_limited" });

    expect(rows(container)).toHaveLength(2);
  });

  it("row 1 is the track title while playing, and the album title and artists otherwise", () => {
    const playing = show(states[2]![1]);
    expect(within(rows(playing.container)[0] as HTMLElement).getByRole("group")).toHaveAttribute(
      "aria-label",
      "A one",
    );
    playing.unmount();

    const cued = show(states[0]![1]);
    expect(within(rows(cued.container)[0] as HTMLElement).getByRole("group")).toHaveAttribute(
      "aria-label",
      "Double - First Artist, Second Artist",
    );
  });

  it("with no record row 1 is the heading text", () => {
    const { container } = show({ kind: "idle", notice: null });

    expect(within(rows(container)[0] as HTMLElement).getByRole("group")).toHaveAttribute(
      "aria-label",
      "The platter is empty",
    );
  });

  it("the h2 stays the focus target and is sr-only when a message takes row 2", () => {
    const quiet = show(states[0]![1]);
    expect(screen.getByRole("heading", { level: 2 })).not.toHaveClass("sr-only");
    expect(within(rows(quiet.container)[1] as HTMLElement).getByRole("heading")).toBeInTheDocument();
    quiet.unmount();

    const loud = show(record({ fault: "no_device" }));
    const heading = screen.getByRole("heading", { level: 2 });
    expect(heading).toHaveClass("sr-only");
    expect(heading).toHaveAttribute("tabindex", "-1");
    expect(within(rows(loud.container)[1] as HTMLElement).getByRole("group")).toHaveAttribute(
      "aria-label",
      describeFault("no_device").todo,
    );
  });

  it("Next is not on the display", () => {
    const { container } = show(states[2]![1]);

    expect(within(display(container)).queryByText(/next/i)).toBeNull();
    expect(within(display(container)).queryByText(/last track/i)).toBeNull();
  });

  it("a volume failure lands in row 2 and not in the strip", () => {
    const slow = describeFault("rate_limited");
    const { container } = show(states[2]![1], { volumeFault: "rate_limited" });

    const notice = screen.getByRole("status");
    expect(display(container)).toContainElement(notice);
    expect(notice).toHaveTextContent(slow.explanation);
    expect(container.querySelector(".turntable__actions")).not.toContainElement(notice);
    expect(within(container.querySelector<HTMLElement>(".turntable__actions")!).queryByRole("status")).toBeNull();
  });

  it("the turntable's own fault wins over a volume failure", () => {
    show(record({ fault: "premium_required" }), { volumeFault: "rate_limited" });

    expect(screen.getByRole("alert")).toHaveTextContent(describeFault("premium_required").explanation);
    expect(screen.queryByText(describeFault("rate_limited").explanation)).toBeNull();
  });

  describe("at 1x the rows clip, at 2x and more they move", () => {
    const wide = (width: number, box: number) => {
      vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue({ width } as DOMRect);
      vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(box);
    };
    afterEach(() => vi.restoreAllMocks());

    it("at scale 1 an overflowing row shows an ellipsis and never moves", () => {
      wide(900, 100);
      const { container } = show(states[2]![1], {}, textMetricsValue(1, "pixel"));

      const marquees = [...container.querySelectorAll(".display .marquee")];
      expect(marquees.length).toBeGreaterThan(0);
      for (const marquee of marquees) expect(marquee).toHaveAttribute("data-state", "ellipsis");
    });

    it("at scale 3 the same overflow moves", () => {
      wide(900, 100);
      const { container } = show(states[2]![1], {}, textMetricsValue(3, "pixel"));

      const marquees = [...container.querySelectorAll(".display .marquee")];
      expect(marquees.length).toBeGreaterThan(0);
      for (const marquee of marquees) expect(marquee).toHaveAttribute("data-state", "moving");
    });
  });
});

describe("a fault takes both rows of the display", () => {
  const label = (container: HTMLElement, row: number) =>
    rows(container)[row]!.querySelector(".marquee")?.getAttribute("aria-label");

  it("a fault puts what happened in row 1 and what to do in row 2, and the title returns when it clears", () => {
    const copy = describeFault("premium_required");
    const quiet = record({ phase: "cued", track: null, track_ms: null, side_ms: null });
    const faulty = record({ phase: "cued", track: null, track_ms: null, side_ms: null, fault: "premium_required" });
    const { container, rerender } = show(quiet);
    expect(label(container, 0)).toBe("Double - First Artist, Second Artist");

    rerender(
      <TextMetricsContext.Provider value={textMetricsValue(3, "pixel")}>
        <TurntableView state={faulty} now={0} {...noop} />
      </TextMetricsContext.Provider>,
    );
    expect(label(container, 0)).toBe(copy.message);
    expect(label(container, 1)).toBe(copy.todo);
    expect(rows(container)).toHaveLength(2);

    rerender(
      <TextMetricsContext.Provider value={textMetricsValue(3, "pixel")}>
        <TurntableView state={quiet} now={0} {...noop} />
      </TextMetricsContext.Provider>,
    );
    expect(label(container, 0)).toBe("Double - First Artist, Second Artist");
    expect(label(container, 1)).toBe("Side A on the platter");
  });

  it("a volume failure while a side plays does the same, and the track title comes back", () => {
    const copy = describeFault("unreachable");
    const { container, rerender } = show(states[2]![1], { volumeFault: "unreachable" });

    expect(label(container, 0)).toBe(copy.message);
    expect(label(container, 1)).toBe(copy.todo);
    rerender(
      <TextMetricsContext.Provider value={textMetricsValue(3, "pixel")}>
        <TurntableView state={states[2]![1]} now={0} {...noop} volumeFault={null} />
      </TextMetricsContext.Provider>,
    );

    expect(label(container, 0)).toBe("A one");
  });

  // The app-shell vocabulary: the shelf, sides, the needle and the runout; never a playlist or a queue.
  it.each([
    "no_device",
    "premium_required",
    "logged_out",
    "rate_limited",
    "quota_exceeded",
    "unreachable",
    "unexpected",
  ] as const)("the vocabulary check passes on the %s copy, in both rows and the announcement", (fault) => {
    const { container } = show(record({ fault }));

    const attributes = [...container.querySelectorAll("[aria-label]")].map((element) =>
      element.getAttribute("aria-label"),
    );
    const words = [container.textContent, ...attributes].join("\n");
    expect(words).toContain(describeFault(fault).message);
    expect(words).toContain(describeFault(fault).todo);
    expect(words).toContain(describeFault(fault).explanation);
    expect(words).not.toMatch(/playlist|queue/i);
  });

  it("the announcement is the full explanation, once", () => {
    const copy = describeFault("no_device");
    show(record({ fault: "no_device" }));

    expect(screen.getByRole("alert")).toHaveTextContent(copy.explanation);
    expect(screen.getAllByRole("alert")).toHaveLength(1);
  });

  it("the accessible alert carries the full explanation while the display shows the short copy", () => {
    const copy = describeFault("premium_required");
    const { container } = show(record({ fault: "premium_required" }));

    const alert = screen.getByRole("alert");
    expect(alert).toHaveClass("sr-only");
    expect(alert.textContent).toBe(copy.explanation);
    expect(alert.textContent).not.toBe(`${copy.message} ${copy.todo}`);
    expect(label(container, 0)).toBe(copy.message);
    expect(label(container, 1)).toBe(copy.todo);
  });

  it("a volume failure announces its full explanation politely while the display stays short", () => {
    const copy = describeFault("quota_exceeded");
    const { container } = show(states[2]![1], { volumeFault: "quota_exceeded" });

    expect(screen.getByRole("status").textContent).toBe(copy.explanation);
    expect(label(container, 0)).toBe(copy.message);
    expect(label(container, 1)).toBe(copy.todo);
  });

  it.each([
    ["a notice", { kind: "idle", notice: { message: "That side is blank.", retryable: false } } as TurntableViewState],
    ["a stopped turntable", { kind: "stopped", message: "The turntable has stopped." } as TurntableViewState],
  ])("%s leaves the record's title or the heading in row 1", (_name, state) => {
    const { container } = show(state);

    expect(label(container, 0)).toBe(
      state.kind === "stopped" ? "The turntable has stopped" : "The platter is empty",
    );
  });
});

describe("screen states in the display (brief section 6)", () => {
  const secondRow = (container: HTMLElement) =>
    rows(container)[1]!.querySelector(".marquee")?.getAttribute("aria-label");

  const noDevice = describeFault("no_device");
  const placed: [string, TurntableViewState, string][] = [
    ["loading", { kind: "loading" }, "Checking the turntable…"],
    ["idle", { kind: "idle", notice: null }, "Put a record on."],
    [
      "stopped",
      { kind: "stopped", message: "The turntable has stopped." },
      "The turntable has stopped. Restart Elepé to use the turntable again.",
    ],
    [
      "error",
      { kind: "error", message: "Spotify could not be reached.", retryable: true },
      "Spotify could not be reached.",
    ],
    ["cued", states[0]![1], "Side A on the platter"],
    ["needle up", states[1]![1], "Needle up on side A"],
    ["playing", states[2]![1], "Playing side A"],
    ["runout", states[3]![1], "Side A has run out"],
    ["a fault", record({ fault: "no_device" }), noDevice.todo],
  ];

  it.each(placed)("%s renders its copy in the second row", (_name, state, copy) => {
    const { container } = show(state);

    expect(secondRow(container)).toBe(copy);
  });

  it.each(placed)("%s puts no paragraph on the display but the hidden announcements", (_name, state) => {
    const { container } = show(state);

    expect(rows(container)).toHaveLength(2);
    for (const paragraph of display(container).querySelectorAll("p")) {
      expect(paragraph).toHaveClass("sr-only");
    }
  });

  it("the playing and runout announcements are paragraphs the display keeps out of sight", () => {
    const playing = show(states[2]![1]);
    expect(display(playing.container).querySelectorAll("p.sr-only")).toHaveLength(1);
    playing.unmount();

    const runout = show(states[3]![1]);
    expect(display(runout.container).querySelectorAll("p.sr-only")).toHaveLength(1);
  });
});

describe("the display rows sit at the layout.json areas", () => {
  const var_ = (container: HTMLElement, name: string) =>
    Number(container.querySelector<HTMLElement>(".display")!.style.getPropertyValue(name));

  it.each([
    [3, "pixel", [24, 38, 51]],
    [3, "accessible", [24, 38, 51]],
    [2, "pixel", [24, 38, 52]],
    [4, "pixel", [24, 38, 52]],
    [2, "accessible", [24, 39, 54]],
  ] as const)("the display rows sit at y 24, 38 and 51 (at %ix, %s: %j)", (scale, face, ys) => {
    const { container } = show(states[2]![1], {}, textMetricsValue(scale, face));
    const at = ["--title-y", "--line-y", "--progress-y"].map((name) => layers.display.y + var_(container, name));

    expect(at).toEqual(ys);
    expect([var_(container, "--row-x"), var_(container, "--row-w")]).toEqual([5, 171]);
  });

  it("puts the two rows in the display and the heading's row second, in order", () => {
    const { container } = show(states[2]![1], {}, textMetricsValue(3, "pixel"));
    const [first, second] = rows(container);

    expect(first).toHaveClass("turntable__title");
    expect(second).toHaveClass("turntable__line");
  });
});

describe("the progress bar's height comes from the display layout", () => {
  // Two accessible lines leave 2 art px of the 32 the display holds at 2x and 4x.
  it.each([
    [2, "pixel", "4"],
    [3, "pixel", "4"],
    [4, "pixel", "4"],
    [3, "accessible", "4"],
    [2, "accessible", "2"],
    [4, "accessible", "2"],
  ] as const)("at %ix in the %s face the display carries %s art px of progress", (scale, face, height) => {
    const { container } = show(states[2]![1], {}, textMetricsValue(scale, face));

    expect(container.querySelector<HTMLElement>(".display")!.style.getPropertyValue("--progress-height")).toBe(height);
    expect(screen.getByRole("progressbar", { name: "Side A progress" })).toBeInTheDocument();
  });
});

describe("the second row of an empty platter while Spotify is not connected", () => {
  const rows = (props: Partial<ComponentProps<typeof TurntableView>>) => {
    const { container } = render(
      <TurntableView state={{ kind: "idle", notice: null }} now={0} {...noop} connectFirst {...props} />,
    );
    return [...container.querySelectorAll(".display .display__row .marquee")].map((row) => row.getAttribute("aria-label"));
  };

  it("says to connect first when nothing else needs saying", () => {
    expect(rows({})).toEqual(["The platter is empty", "Connect to Spotify first."]);
  });

  it("gives the row to a notice", () => {
    expect(rows({ state: { kind: "idle", notice: { message: "That album is not on your shelf.", retryable: false } } })[1]).toBe(
      "That album is not on your shelf.",
    );
  });

  it("gives both rows to a volume failure", () => {
    const { message, todo } = describeFault("unreachable");

    expect(rows({ volumeFault: "unreachable" })).toEqual([message, todo]);
  });

  it("gives both rows to a turntable fault of a record", () => {
    const { message, todo } = describeFault("no_device");

    expect(rows({ state: record({ fault: "no_device" }) })).toEqual([message, todo]);
  });
});

describe("the display when the connection is lost", () => {
  const pairs = [
    ["ended", "Your login ended."],
    ["logged_out", "You are logged out."],
    ["unknown_client_id", "Set up Spotify again."],
  ] as const;
  const rows = (container: HTMLElement) =>
    [...container.querySelectorAll(".display .display__row")].map((row) =>
      row.querySelector(".marquee")?.getAttribute("aria-label"),
    );

  it.each(states.flatMap(([name, state]) => pairs.map(([lost, title]) => [name, lost, title, state] as const)))(
    "%s: %s reads in both rows and is said as an alert",
    (_name, lost, title, state) => {
      const { container } = show(state, { lost });

      expect(rows(container)).toEqual([title, "Put the record back."]);
      expect(screen.getByRole("alert")).toHaveTextContent(`${title} Put the record back.`);
    },
  );

  it("is said once: the same session drawn again changes no live region", () => {
    const state = states[2]![1];
    const view = show(state, { lost: "ended" });
    const changes: MutationRecord[] = [];
    const observer = new MutationObserver((records) => changes.push(...records));
    observer.observe(screen.getByRole("alert"), { subtree: true, childList: true, characterData: true });

    view.rerender(
      <TextMetricsContext.Provider value={textMetricsValue(3, "pixel")}>
        <TurntableView state={state} now={5_000} {...noop} lost="ended" />
      </TextMetricsContext.Provider>,
    );

    expect([...changes, ...observer.takeRecords()]).toEqual([]);
    observer.disconnect();
  });

  it("with no record on leaves today's order, so a pause that did not arrive is told", () => {
    const { container } = show({ kind: "idle", notice: null, fault: "pause_given_up" }, { lost: "ended" });

    expect(rows(container)).toEqual(["Spotify did not pause.", "Pause it in Spotify."]);
  });

  it("says nothing of the session while the turntable is still being read", () => {
    const { container } = show({ kind: "loading" }, { lost: "ended" });

    expect(rows(container)[1]).toBe("Checking the turntable…");
  });
});
