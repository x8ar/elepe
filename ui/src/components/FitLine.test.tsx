import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { FitLine } from "./FitLine";
import { ManualScheduler } from "./testScheduler";

const TEXT = "Opening Night, a title longer than its row";
const overflowing = () => ({ content: 90, box: 40 });
const fitting = () => ({ content: 10, box: 40 });

/** The clock the moving lines follow; each test starts a new one. */
let scheduler = new ManualScheduler();
const advance = (ms: number) => act(() => scheduler.advance(ms));
const offset = (container: HTMLElement) =>
  Number(container.querySelector("[data-offset]")?.getAttribute("data-offset") ?? NaN);

beforeEach(() => {
  scheduler = new ManualScheduler();
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
});
afterEach(() => vi.useRealTimers());

describe("FitLine", () => {
  it("always mode moves an overflowing line", () => {
    const { container } = render(<FitLine text={TEXT} mode="always" measure={overflowing} scheduler={scheduler} />);

    advance(2000);

    expect(offset(container)).toBe(10);
    expect(screen.getByRole("group", { name: TEXT })).toHaveAttribute("data-state", "moving");
  });

  it("focus mode shows an ellipsis at rest and moves only on focus or hover", async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const { container } = render(
      <FitLine text={TEXT} mode="focus" measure={overflowing} scheduler={scheduler} />,
    );
    const line = screen.getByRole("group", { name: TEXT });

    advance(5000);
    expect(line).toHaveAttribute("data-state", "ellipsis");
    expect(container.querySelector("[data-offset]")).toBeNull();

    await user.hover(line);
    expect(line).toHaveAttribute("data-state", "moving");
    advance(2000);
    expect(offset(container)).toBe(10);

    await user.unhover(line);
    expect(line).toHaveAttribute("data-state", "ellipsis");
    expect(container.querySelector("[data-offset]")).toBeNull();

    await user.tab();
    expect(line).toHaveFocus();
    expect(line).toHaveAttribute("data-state", "moving");
    advance(1550);
    expect(offset(container)).toBe(1);

    await user.tab();
    expect(line).toHaveAttribute("data-state", "ellipsis");
  });

  it("starts each focus from the pass start", async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const { container } = render(
      <FitLine text={TEXT} mode="focus" measure={overflowing} scheduler={scheduler} />,
    );
    const line = screen.getByRole("group", { name: TEXT });

    await user.hover(line);
    advance(2000);
    expect(offset(container)).toBe(10);
    await user.unhover(line);
    await user.hover(line);

    expect(offset(container)).toBe(0);
    advance(1550);
    expect(offset(container)).toBe(1);
  });

  it("a line that fits never moves and is not a tab stop in focus mode", async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const { container } = render(
      <>
        <FitLine text="Short" mode="focus" measure={fitting} />
        <FitLine text="Also short" mode="always" measure={fitting} />
      </>,
    );

    await user.tab();
    advance(5000);

    expect(container.querySelector("[data-offset]")).toBeNull();
    expect(screen.getByRole("group", { name: "Short" })).not.toHaveFocus();
    expect(screen.getByRole("group", { name: "Short" })).toHaveAttribute("data-state", "fits");
    expect(screen.getByRole("group", { name: "Also short" })).toHaveAttribute("data-state", "fits");
  });

  it("the accessible name is the full text in both modes", () => {
    render(
      <>
        <FitLine text={TEXT} mode="always" measure={overflowing} />
        <FitLine text="Second line of a history entry" mode="focus" measure={overflowing} />
      </>,
    );

    expect(screen.getByRole("group", { name: TEXT })).toBeInTheDocument();
    expect(screen.getByRole("group", { name: "Second line of a history entry" })).toBeInTheDocument();
  });
});

describe("FitLine under reduced motion and clip", () => {
  it("renders an ellipsis and no movement in always and focus modes", async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const { container } = render(
      <>
        <FitLine text={TEXT} mode="always" measure={overflowing} reducedMotion />
        <FitLine text="Second line of a history entry" mode="focus" measure={overflowing} reducedMotion />
      </>,
    );
    const second = screen.getByRole("group", { name: "Second line of a history entry" });

    await user.hover(second);
    advance(10_000);

    expect(screen.getByRole("group", { name: TEXT })).toHaveAttribute("data-state", "ellipsis");
    expect(second).toHaveAttribute("data-state", "revealed");
    expect(container.querySelector("[data-offset]")).toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("shows the full text in the panel on focus and on hover", async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const { container } = render(<FitLine text={TEXT} mode="always" measure={overflowing} reducedMotion />);
    const line = screen.getByRole("group", { name: TEXT });

    await user.hover(line);
    expect(container.querySelector(".marquee__full")).toHaveTextContent(TEXT);
    await user.unhover(line);
    expect(container.querySelector(".marquee__full")).toBeNull();

    await user.tab();
    expect(container.querySelector(".marquee__full")).toHaveTextContent(TEXT);
  });

  it("clip shows an ellipsis, never moves and keeps the full text as the name", () => {
    const { container } = render(
      <>
        <FitLine text={TEXT} mode="always" measure={overflowing} clip />
        <FitLine text="Second line of a history entry" mode="focus" measure={overflowing} clip />
      </>,
    );

    advance(10_000);

    expect(screen.getByRole("group", { name: TEXT })).toHaveAttribute("data-state", "ellipsis");
    expect(
      screen.getByRole("group", { name: "Second line of a history entry" }),
    ).toHaveAttribute("data-state", "ellipsis");
    expect(container.querySelector("[data-offset]")).toBeNull();
  });
});
