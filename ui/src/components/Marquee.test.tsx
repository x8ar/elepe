import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { Marquee } from "./Marquee";

const TITLE = "A very long title that does not fit its box";
/** The measure the tests inject: widths in art pixels, as `measureDom` reports them. */
const overflowing = () => ({ content: 40, box: 20 });
const fitting = () => ({ content: 10, box: 20 });

const advance = (ms: number) => act(() => void vi.advanceTimersByTime(ms));
const offset = (container: HTMLElement) =>
  Number(container.querySelector("[data-offset]")?.getAttribute("data-offset"));

beforeEach(() => vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] }));
afterEach(() => vi.useRealTimers());

describe("Marquee", () => {
  it("does not move when the title fits", () => {
    const { container } = render(<Marquee text="Short" measure={fitting} />);

    advance(10_000);

    expect(container.querySelector("[data-offset]")).toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.getByRole("group", { name: "Short" })).toHaveAttribute("data-state", "fits");
  });

  it("moves in whole-pixel steps at 20 steps per second when it overflows", () => {
    const { container } = render(<Marquee text={TITLE} measure={overflowing} />);

    expect(screen.getByRole("group", { name: TITLE })).toHaveAttribute("data-state", "moving");
    advance(1500);
    expect(offset(container)).toBe(0);
    advance(50);
    expect(offset(container)).toBe(1);
    advance(450);
    expect(offset(container)).toBe(10);

    // Sampled every 50 ms the offset only ever grows by one art pixel at a time.
    let last = offset(container);
    for (let i = 0; i < 20; i += 1) {
      advance(50);
      const now = offset(container);
      expect(Number.isInteger(now)).toBe(true);
      expect(now - last).toBe(1);
      last = now;
    }
  });

  it("pauses 1.5 s at each pass start", () => {
    const { container } = render(<Marquee text={TITLE} measure={overflowing} />);

    // One pass is the text width plus the gap: 40 + 8 = 48 steps after the first pause.
    advance(1500 + 48 * 50 - 50);
    expect(offset(container)).toBe(47);
    advance(50);
    expect(offset(container)).toBe(0);
    advance(1450);
    expect(offset(container)).toBe(0);
    advance(50);
    expect(offset(container)).toBe(0);
    advance(50);
    expect(offset(container)).toBe(1);
  });

  it("stops with the pause key and goes on from the same place with the resume key", async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const { container } = render(<Marquee text={TITLE} measure={overflowing} />);
    advance(2000);
    expect(offset(container)).toBe(10);

    await user.click(screen.getByRole("button", { name: "Pause the title" }));
    advance(5000);
    expect(offset(container)).toBe(10);
    expect(screen.getByRole("group", { name: TITLE })).toHaveAttribute("data-state", "paused");

    await user.click(screen.getByRole("button", { name: "Resume the title" }));
    advance(100);
    expect(offset(container)).toBe(12);
  });

  it("names the container with the full title and hides the moving copies", () => {
    const { container } = render(<Marquee text={TITLE} measure={overflowing} />);

    expect(screen.getByRole("group", { name: TITLE })).toBeInTheDocument();
    const copies = container.querySelectorAll(".marquee__copy");
    expect(copies).toHaveLength(2);
    for (const copy of copies) {
      expect(copy).toHaveAttribute("aria-hidden", "true");
      expect(copy).toHaveTextContent(TITLE);
    }
  });

  it("measures again when the text changes", () => {
    const byLength = ({ copy }: { copy: HTMLElement }) => ({
      content: (copy.textContent ?? "").length,
      box: 20,
    });
    const { rerender } = render(<Marquee text="Short" measure={byLength} />);
    expect(screen.getByRole("group", { name: "Short" })).toHaveAttribute("data-state", "fits");

    rerender(<Marquee text={TITLE} measure={byLength} />);

    expect(screen.getByRole("group", { name: TITLE })).toHaveAttribute("data-state", "moving");
  });
});
