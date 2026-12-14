import { render, screen, within } from "@testing-library/react";

import { fourSides, snapshot, twoSides } from "./testFixtures";
import { TurntableView } from "./TurntableView";
import type { TurntableViewState } from "./turntableState";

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

describe("the display keeps the title, the time and the notices", () => {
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
        onRetry={vi.fn()}
      />,
    );
    const display = container.querySelector<HTMLElement>(".display")!;
    const inside = within(display);

    expect(inside.queryAllByRole("list")).toEqual([]);
    expect(inside.queryAllByRole("listitem")).toEqual([]);
    expect(inside.queryByRole("group", { name: /disc/i })).toBeNull();
    expect(inside.queryAllByRole("button")).toEqual([]);
    // The record's own title stays; the sides and tracks are on the back of the sleeve.
    expect(inside.getByText(state.sides!.title)).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
