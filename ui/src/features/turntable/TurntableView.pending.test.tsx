import { act, fireEvent, render, screen } from "@testing-library/react";

import { displayPlacement } from "./displayLayout";
import { reduceMotion, restoreMotion, snapshot, sides } from "./testFixtures";
import { TurntableView } from "./TurntableView";
import type { TurntableViewState } from "./turntableState";
import {
  TextMetricsContext,
  textMetricsValue,
} from "../window/TextMetricsContext";
import type { Face } from "../window/textMetrics";

beforeEach(reduceMotion);
afterEach(() => {
  restoreMotion();
  vi.useRealTimers();
});

const record = (over: Parameters<typeof snapshot>[0]): TurntableViewState => ({
  kind: "record",
  snapshot: snapshot(over),
  at: 0,
  sides,
  notice: null,
});
const cued = record({ phase: "cued", track: null, track_ms: null, side_ms: null });
const playing = record({ phase: "playing" });
const needleUp = record({ phase: "needle_up", track: 1, track_ms: 20_000, side_ms: 320_000 });

/** A command that settles when the test says so, like the real one that takes about 2.3 s. */
function slow() {
  let settle!: (outcome: "resolve" | "reject") => void;
  const command = vi.fn(
    () =>
      new Promise<void>((resolve, reject) => {
        settle = (outcome) => (outcome === "resolve" ? resolve() : reject(new Error("refused")));
      }),
  );
  return { command, settle: (outcome: "resolve" | "reject") => settle(outcome) };
}

function setup(state: TurntableViewState, over: { onDrop?: () => void | Promise<unknown>; onLift?: () => void | Promise<unknown> } = {}) {
  return render(
    <TurntableView
      state={state}
      now={0}
      onDrop={over.onDrop ?? vi.fn()}
      onChooseSide={vi.fn()}
      onChooseTrack={vi.fn()}
      onLift={over.onLift ?? vi.fn()}
      onFlip={vi.fn()}
      onEject={vi.fn()}
    />,
  );
}

describe("a pending cue after Drop and Lift (G3 F26)", () => {
  it("activating Drop shows the pending cue before the command resolves, within 100 ms", () => {
    vi.useFakeTimers();
    const drop = slow();
    setup(cued, { onDrop: drop.command });
    expect(screen.queryByRole("group", { name: "Lowering the needle…" })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Drop the needle" }));

    // No timer has run: the cue is on the display in the click's own render, and the command is still out.
    expect(drop.command).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("group", { name: "Lowering the needle…" })).toBeInTheDocument();
    act(() => vi.advanceTimersByTime(100));
    expect(screen.getByRole("group", { name: "Lowering the needle…" })).toBeInTheDocument();
  });

  it("tells a listener who cannot see the display, in a polite status", () => {
    setup(cued, { onDrop: slow().command });

    fireEvent.click(screen.getByRole("button", { name: "Drop the needle" }));

    expect(screen.getByRole("status")).toHaveTextContent("Lowering the needle…");
  });

  it("is gone when the command resolves", async () => {
    const drop = slow();
    setup(cued, { onDrop: drop.command });
    fireEvent.click(screen.getByRole("button", { name: "Drop the needle" }));

    await act(async () => drop.settle("resolve"));

    expect(screen.queryByRole("group", { name: "Lowering the needle…" })).toBeNull();
    expect(screen.getByRole("heading", { name: /side a on the platter/i })).toBeVisible();
  });

  it("is gone when the command is refused, so what the store says can be read", async () => {
    const drop = slow();
    setup(cued, { onDrop: drop.command });
    fireEvent.click(screen.getByRole("button", { name: "Drop the needle" }));

    await act(async () => drop.settle("reject"));

    expect(screen.queryByRole("group", { name: "Lowering the needle…" })).toBeNull();
  });

  it("Resume lowers the needle too, and Lift says it lifts", () => {
    const { unmount } = setup(needleUp, { onDrop: slow().command });
    fireEvent.click(screen.getByRole("button", { name: "Resume" }));
    expect(screen.getByRole("group", { name: "Lowering the needle…" })).toBeInTheDocument();
    unmount();

    setup(playing, { onLift: slow().command });
    fireEvent.click(screen.getByRole("button", { name: "Lift the needle" }));
    expect(screen.getByRole("group", { name: "Lifting the needle…" })).toBeInTheDocument();
  });

  it("shows nothing for a command that answers at once (no promise): the state is the answer", () => {
    setup(cued, { onDrop: vi.fn() });

    fireEvent.click(screen.getByRole("button", { name: "Drop the needle" }));

    expect(screen.queryByRole("group", { name: "Lowering the needle…" })).toBeNull();
  });
});

describe("the vocabulary check on the pending copy (G3 F26)", () => {
  const COPY = ["Lowering the needle…", "Lifting the needle…"];

  it("says needle and never playlist or queue", () => {
    for (const copy of COPY) {
      expect(copy).toMatch(/needle/i);
      expect(copy).not.toMatch(/playlist|queue/i);
    }
  });

  it.each(
    [2, 3, 4].flatMap((scale) => (["pixel", "accessible"] as Face[]).map((face) => [scale, face] as const)),
  )("fits the display's row at %ix in the %s face", (scale, face) => {
    const { metrics } = textMetricsValue(scale, face);
    for (const copy of COPY) expect(metrics.width(copy)).toBeLessThanOrEqual(displayPlacement(metrics).w);
  });

  it("is said in the display and its status: nothing else on screen says playlist or queue", () => {
    const { container } = render(
      <TextMetricsContext.Provider value={textMetricsValue(3, "pixel")}>
        <TurntableView
          state={cued}
          now={0}
          onDrop={slow().command}
          onChooseSide={vi.fn()}
          onChooseTrack={vi.fn()}
          onLift={vi.fn()}
          onFlip={vi.fn()}
          onEject={vi.fn()}
        />
      </TextMetricsContext.Provider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Drop the needle" }));

    expect(container.textContent).not.toMatch(/playlist|queue/i);
  });
});
