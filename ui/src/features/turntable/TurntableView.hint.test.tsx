import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { reduceMotion, restoreMotion, snapshot, sides } from "./testFixtures";
import { TurntableView } from "./TurntableView";
import type { FaultCode, TurntableViewState } from "./turntableState";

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
const runout = record({ phase: "runout" });

const BAY = { name: "Open the back of the sleeve" };
const bay = () => screen.getByRole("button", BAY);
const HINT = "Lift the needle first.";

function setup(state: TurntableViewState, volumeFault: FaultCode | null = null) {
  const handlers = {
    onDrop: vi.fn(),
    onChooseSide: vi.fn(),
    onChooseTrack: vi.fn(),
    onLift: vi.fn(),
    onFlip: vi.fn(),
    onEject: vi.fn(),
  };
  const view = render(<TurntableView state={state} now={0} volumeFault={volumeFault} {...handlers} />);
  const again = (next: TurntableViewState) =>
    view.rerender(<TurntableView state={next} now={0} volumeFault={volumeFault} {...handlers} />);
  return { ...handlers, ...view, again };
}

describe("the bay while a side plays (R2-D7)", () => {
  it('is a button named "Open the back of the sleeve" with aria-disabled="true" and the description "Lift the needle first"', () => {
    setup(playing);

    expect(bay()).toHaveAttribute("aria-disabled", "true");
    expect(bay()).toHaveAccessibleDescription("Lift the needle first");
    expect(bay()).not.toBeDisabled();
  });

  it.each([
    ["needle up", needleUp],
    ["cued", cued],
    ["runout", runout],
  ])("with the needle %s has no aria-disabled and no description", (_, state) => {
    setup(state);

    expect(bay()).not.toHaveAttribute("aria-disabled");
    expect(bay()).not.toHaveAttribute("aria-describedby");
    expect(bay()).toHaveAccessibleDescription("");
  });

  it("is still not offered with no sides known or with nothing on the platter", () => {
    const { again } = setup({ ...playing, sides: null } as TurntableViewState);
    expect(screen.queryByRole("button", BAY)).toBeNull();

    again({ kind: "idle", notice: null });
    expect(screen.queryByRole("button", BAY)).toBeNull();
  });

  it("pressing it opens nothing: no dialog, no pull-out step, and the bay keeps the focus", () => {
    const { container } = setup(playing);
    bay().focus();

    fireEvent.click(bay());

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(container.querySelector(".sleeve-flap")).toBeNull();
    expect(bay()).toHaveAttribute("aria-expanded", "false");
    expect(bay()).toHaveFocus();
  });

  it('shows "Lift the needle first." in display row 2, in a polite status and no alert', () => {
    setup(playing);
    expect(screen.queryByRole("group", { name: HINT })).toBeNull();

    fireEvent.click(bay());

    expect(screen.getByRole("group", { name: HINT })).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent(HINT);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it.each([
    ["Enter", "{Enter}"],
    ["Space", " "],
  ])("%s on the focused bay does the same", async (_, key) => {
    const user = userEvent.setup();
    setup(playing);
    bay().focus();

    await user.keyboard(key);

    expect(screen.getByRole("group", { name: HINT })).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(bay()).toHaveFocus();
  });

  it("the hint clears after 3 s", () => {
    vi.useFakeTimers();
    setup(playing);
    fireEvent.click(bay());

    act(() => vi.advanceTimersByTime(2999));
    expect(screen.getByRole("group", { name: HINT })).toBeInTheDocument();
    act(() => vi.advanceTimersByTime(1));

    expect(screen.queryByRole("group", { name: HINT })).toBeNull();
    expect(screen.getByRole("group", { name: "Playing side A" })).toBeInTheDocument();
  });

  it("a second press restarts the 3 s", () => {
    vi.useFakeTimers();
    setup(playing);
    fireEvent.click(bay());
    act(() => vi.advanceTimersByTime(2000));

    fireEvent.click(bay());
    act(() => vi.advanceTimersByTime(2999));
    expect(screen.getByRole("group", { name: HINT })).toBeInTheDocument();
    act(() => vi.advanceTimersByTime(1));

    expect(screen.queryByRole("group", { name: HINT })).toBeNull();
  });

  it("the hint goes at once when the needle is lifted and the bay opens", () => {
    reduceMotion();
    const { again } = setup(playing);
    fireEvent.click(bay());
    expect(screen.getByRole("group", { name: HINT })).toBeInTheDocument();

    again(needleUp);
    expect(screen.queryByRole("group", { name: HINT })).toBeNull();
    fireEvent.click(bay());

    expect(screen.getByRole("dialog", { name: "Back of the sleeve" })).toBeInTheDocument();
    expect(screen.queryByText(HINT)).toBeNull();
  });

  it("the hint does not come back when the needle drops again", () => {
    reduceMotion();
    const { again } = setup(playing);
    fireEvent.click(bay());

    again(needleUp);
    again(playing);

    expect(screen.queryByRole("group", { name: HINT })).toBeNull();
  });

  it("a fault, a volume failure or a notice is not replaced by the hint", () => {
    const withNotice: TurntableViewState = {
      ...playing,
      notice: { message: "Spotify said no.", retryable: false },
    } as TurntableViewState;
    const withFault = record({ phase: "playing", fault: "no_device" });
    for (const [state, fault] of [
      [withFault, null],
      [playing, "rate_limited"],
      [withNotice, null],
    ] as const) {
      const { container, unmount } = setup(state, fault);
      const before = container.querySelector(".turntable__line")?.textContent;

      fireEvent.click(bay());

      expect(container.querySelector(".turntable__line")?.textContent).toBe(before);
      expect(container.textContent).not.toContain(HINT);
      unmount();
    }
  });
});

describe("while a side plays only the bay is withheld", () => {
  it("the Drop/Lift key is operable and nothing else is aria-disabled or disabled", () => {
    const { container, onLift } = setup(playing);

    const withheld = [...container.querySelectorAll("button")].filter(
      (button) => button.matches('[aria-disabled="true"], :disabled') || button.closest("[inert]"),
    );
    expect(withheld.map((button) => button.textContent)).toEqual(["Open the back of the sleeve"]);
    // The bay is withheld but reachable: it is not inert.
    expect(bay().closest("[inert]")).toBeNull();
    expect(container.querySelectorAll('[aria-disabled="true"]')).toHaveLength(1);

    const key = screen.getByRole("button", { name: "Lift the needle" });
    expect(key).not.toBeDisabled();
    expect(key.closest("[inert]")).toBeNull();
    fireEvent.click(key);
    expect(onLift).toHaveBeenCalledTimes(1);
  });
});
