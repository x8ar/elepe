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

  it("a paused marquee shows the pause glyph and a running one does not", async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const { container } = render(<Marquee text={TITLE} measure={overflowing} />);
    const glyph = () => container.querySelector(".marquee__pause");
    expect(glyph()).toBeNull();

    await user.click(screen.getByRole("button", { name: "Pause the title" }));
    expect(glyph()).not.toBeNull();
    expect(glyph()).toHaveAttribute("aria-hidden", "true");
    expect(glyph()).toBeEmptyDOMElement();

    await user.click(screen.getByRole("button", { name: "Resume the title" }));
    expect(glyph()).toBeNull();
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

describe("Marquee under reduced motion", () => {
  it("renders an ellipsis and no movement, with no pause key", () => {
    const { container } = render(
      <Marquee text={TITLE} measure={overflowing} reducedMotion />,
    );

    advance(10_000);

    expect(screen.getByRole("group", { name: TITLE })).toHaveAttribute("data-state", "ellipsis");
    expect(container.querySelector("[data-offset]")).toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("shows a title that fits as it is", () => {
    render(<Marquee text="Short" measure={fitting} reducedMotion />);

    expect(screen.getByRole("group", { name: "Short" })).toHaveAttribute("data-state", "fits");
  });

  it("shows the full title in a panel on hover and on focus, and only then", async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const { container } = render(<Marquee text={TITLE} measure={overflowing} reducedMotion />);
    const title = screen.getByRole("group", { name: TITLE });
    const panel = () => container.querySelector(".marquee__full");
    expect(panel()).toBeNull();

    await user.hover(title);
    expect(panel()).toHaveTextContent(TITLE);
    expect(title).toHaveAttribute("data-state", "revealed");

    await user.unhover(title);
    expect(panel()).toBeNull();

    await user.tab();
    expect(title).toHaveFocus();
    expect(panel()).toHaveTextContent(TITLE);

    await user.tab();
    expect(panel()).toBeNull();
  });

  it("follows the system setting when none is given", () => {
    const original = window.matchMedia;
    window.matchMedia = ((query: string) => ({
      matches: query.includes("prefers-reduced-motion"),
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    })) as unknown as typeof window.matchMedia;
    try {
      render(<Marquee text={TITLE} measure={overflowing} />);
      advance(10_000);

      expect(screen.getByRole("group", { name: TITLE })).toHaveAttribute("data-state", "ellipsis");
    } finally {
      window.matchMedia = original;
    }
  });
});

describe("Marquee clip", () => {
  it("shows an ellipsis, never moves and keeps the full text as the name", () => {
    const { container } = render(<Marquee text={TITLE} measure={overflowing} clip />);
    const title = screen.getByRole("group", { name: TITLE });

    advance(10_000);

    expect(title).toHaveAttribute("data-state", "ellipsis");
    expect(container.querySelector("[data-offset]")).toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
    expect(title).toHaveTextContent(TITLE);
  });

  it("shows the full text in the reveal panel on hover and on focus, and only then", async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const { container } = render(<Marquee text={TITLE} measure={overflowing} clip />);
    const title = screen.getByRole("group", { name: TITLE });
    const panel = () => container.querySelector(".marquee__full");
    expect(panel()).toBeNull();

    await user.hover(title);
    advance(10_000);
    expect(panel()).toHaveTextContent(TITLE);
    expect(title).toHaveAttribute("data-state", "revealed");
    expect(container.querySelector("[data-offset]")).toBeNull();

    await user.unhover(title);
    expect(panel()).toBeNull();

    await user.tab();
    expect(title).toHaveFocus();
    expect(panel()).toHaveTextContent(TITLE);
    await user.tab();
    expect(panel()).toBeNull();
  });

  it("is a tab stop only while its text is truncated", async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const { unmount } = render(<Marquee text={TITLE} mode="focus" measure={overflowing} clip />);
    await user.tab();
    expect(screen.getByRole("group", { name: TITLE })).toHaveFocus();
    unmount();

    render(<Marquee text="Short" mode="focus" measure={fitting} clip />);
    await user.tab();
    expect(screen.getByRole("group", { name: "Short" })).not.toHaveFocus();
  });

  it("shows no reveal panel for a title that fits", async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const { container } = render(<Marquee text="Short" measure={fitting} clip />);

    await user.hover(screen.getByRole("group", { name: "Short" }));

    expect(container.querySelector(".marquee__full")).toBeNull();
  });
});
