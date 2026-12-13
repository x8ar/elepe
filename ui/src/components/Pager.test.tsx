import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";

import { Pager } from "./Pager";

/** A pager that holds its own page, with a key before it and one after to focus. */
function Harness({ count, start = 0 }: { count: number; start?: number }) {
  const [index, setIndex] = useState(start);
  return (
    <>
      <button type="button">Outside</button>
      <Pager index={index} count={count} onChange={setIndex}>
        <button type="button">Inside</button>
      </Pager>
    </>
  );
}

describe("Pager", () => {
  it("has keys named Previous page and Next page", () => {
    render(<Harness count={3} />);

    expect(screen.getByRole("button", { name: "Previous page" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Next page" })).toBeInTheDocument();
    expect(screen.getByText("Inside")).toBeInTheDocument();
  });

  it("moves to the next and the previous page with the keys", async () => {
    const user = userEvent.setup();
    render(<Harness count={3} />);

    await user.click(screen.getByRole("button", { name: "Next page" }));
    expect(screen.getByText("Page 2 of 3")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Next page" }));
    expect(screen.getByText("Page 3 of 3")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Previous page" }));
    expect(screen.getByText("Page 2 of 3")).toBeInTheDocument();
  });

  it("marks the ends aria-disabled and keeps focus on the key", async () => {
    const user = userEvent.setup();
    render(<Harness count={2} />);
    const previous = screen.getByRole("button", { name: "Previous page" });
    const next = screen.getByRole("button", { name: "Next page" });

    expect(previous).toHaveAttribute("aria-disabled", "true");
    expect(next).toHaveAttribute("aria-disabled", "false");
    await user.click(previous);
    expect(screen.getByText("Page 1 of 2")).toBeInTheDocument();

    next.focus();
    await user.keyboard("{Enter}");

    expect(screen.getByText("Page 2 of 2")).toBeInTheDocument();
    expect(next).toHaveAttribute("aria-disabled", "true");
    expect(previous).toHaveAttribute("aria-disabled", "false");
    expect(next).toHaveFocus();
    await user.keyboard("{Enter}");
    expect(screen.getByText("Page 2 of 2")).toBeInTheDocument();
    expect(next).toHaveFocus();
  });

  it("changes the page with Page Up and Page Down inside its region", async () => {
    const user = userEvent.setup();
    render(<Harness count={3} />);

    screen.getByRole("button", { name: "Inside" }).focus();
    await user.keyboard("{PageDown}");
    expect(screen.getByText("Page 2 of 3")).toBeInTheDocument();
    await user.keyboard("{PageDown}{PageDown}");
    expect(screen.getByText("Page 3 of 3")).toBeInTheDocument();
    await user.keyboard("{PageUp}");
    expect(screen.getByText("Page 2 of 3")).toBeInTheDocument();
  });

  it("ignores Page Up and Page Down outside its region and at the ends", async () => {
    const user = userEvent.setup();
    render(<Harness count={2} />);

    screen.getByRole("button", { name: "Outside" }).focus();
    await user.keyboard("{PageDown}");
    expect(screen.getByText("Page 1 of 2")).toBeInTheDocument();

    screen.getByRole("button", { name: "Inside" }).focus();
    await user.keyboard("{PageUp}");
    expect(screen.getByText("Page 1 of 2")).toBeInTheDocument();
    await user.keyboard("{PageDown}{PageDown}");
    expect(screen.getByText("Page 2 of 2")).toBeInTheDocument();
  });

  it("announces Page 2 of 3 on change only: one polite, atomic status that keeps its place", async () => {
    const user = userEvent.setup();
    render(<Harness count={3} />);
    const status = screen.getByText("Page 1 of 3");

    expect(status).toHaveAttribute("aria-live", "polite");
    expect(status).toHaveAttribute("aria-atomic", "true");

    await user.click(screen.getByRole("button", { name: "Next page" }));

    // The same element changes its text, which is what a live region announces.
    expect(screen.getByText("Page 2 of 3")).toBe(status);
  });

  it("a single page renders no pager keys, only Page 1 of 1 (G3 F18)", () => {
    render(<Harness count={1} />);

    expect(screen.getByText("Page 1 of 1")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Previous page" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Next page" })).toBeNull();
    // Only the key the content brought and the one outside it are left.
    expect(screen.getAllByRole("button").map((key) => key.textContent)).toEqual(["Outside", "Inside"]);
  });

  it("no pages at all is a single page too", () => {
    render(<Harness count={0} />);

    expect(screen.getByText("Page 1 of 1")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Next page" })).toBeNull();
  });
});

describe("Pager variants", () => {
  it("names its keys and position after what it pages", () => {
    render(<Pager index={0} count={2} onChange={() => undefined} noun="sides" />);

    expect(screen.getByRole("button", { name: "Previous sides" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Next sides" })).toBeInTheDocument();
    expect(screen.getByText("Sides 1 of 2")).toBeInTheDocument();
  });

  it("stacked puts the position on a line above one row of keys and adds the extra key to the row", () => {
    const { container } = render(
      <Pager index={0} count={2} onChange={() => undefined} stacked extra={<button type="button">Close</button>} />,
    );
    const status = screen.getByText("Page 1 of 2");
    const previous = screen.getByRole("button", { name: "Previous page" });
    const next = screen.getByRole("button", { name: "Next page" });
    const close = screen.getByRole("button", { name: "Close" });

    expect(container.querySelector(".pager--stacked")).not.toBeNull();
    expect(status.compareDocumentPosition(previous) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(next.compareDocumentPosition(close) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(close.parentElement).toBe(previous.parentElement);
  });

  it("stacked, a single page keeps the extra key and drops the paging keys", () => {
    render(
      <Pager index={0} count={1} onChange={() => undefined} stacked extra={<button type="button">Close</button>} />,
    );

    expect(screen.getByText("Page 1 of 1")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Close" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Next page" })).toBeNull();
  });

  it("a single page ignores Page Up and Page Down", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Pager index={0} count={1} onChange={onChange} />);

    await user.keyboard("{PageDown}{PageUp}");
    expect(onChange).not.toHaveBeenCalled();
  });

  it("a footer replaces the paging row and turns Page Up and Page Down off", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(
      <Pager index={0} count={3} onChange={onChange} footer={<p>A question</p>}>
        <button type="button">Inside</button>
      </Pager>,
    );

    expect(screen.getByText("A question")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Next page" })).toBeNull();
    screen.getByRole("button", { name: "Inside" }).focus();
    await user.keyboard("{PageDown}");
    expect(onChange).not.toHaveBeenCalled();
  });

  it("inline: the keys flank the content in one row and the position is spoken, not drawn", async () => {
    const user = userEvent.setup();
    function Inline() {
      const [index, setIndex] = useState(0);
      return (
        <Pager index={index} count={3} onChange={setIndex} inline noun="sides">
          <button type="button">Inside</button>
        </Pager>
      );
    }
    const { container } = render(<Inline />);

    const row = container.querySelector(".pager--inline")!;
    expect([...row.children].map((child) => child.textContent)).toEqual(["<", "Inside", ">"]);
    expect(screen.getByText("Sides 1 of 3")).toHaveClass("sr-only");
    await user.click(screen.getByRole("button", { name: "Next sides" }));
    expect(screen.getByText("Sides 2 of 3")).toBeInTheDocument();
  });
});

describe("Pager footer as a slot", () => {
  /** A pager whose footer is a question that places the paging keys itself, before its own keys. */
  function Question({ count, noun, start = 0 }: { count: number; noun?: string; start?: number }) {
    const [index, setIndex] = useState(start);
    return (
      <Pager
        index={index}
        count={count}
        onChange={setIndex}
        noun={noun}
        footer={({ previous, next, status }) => (
          <div data-testid="question">
            <p>A question</p>
            {previous}
            {next}
            <button type="button">Confirm</button>
            <button type="button">Cancel</button>
            {status}
          </div>
        )}
      >
        <button type="button">Inside</button>
      </Pager>
    );
  }

  it("a footer given as a function receives the previous key, the next key and the position, and places them where it says", () => {
    render(<Question count={3} />);

    const question = screen.getByTestId("question");
    expect([...question.querySelectorAll("button")].map((key) => key.textContent)).toEqual([
      "<",
      ">",
      "Confirm",
      "Cancel",
    ]);
    // the keys sit before the footer's own keys, the position at the end, all inside the footer
    expect(question.lastElementChild).toBe(screen.getByText("Page 1 of 3"));
    expect(screen.getAllByRole("button").map((key) => key.textContent)).toEqual([
      "Inside",
      "<",
      ">",
      "Confirm",
      "Cancel",
    ]);
  });

  it("the position given to a footer is spoken, not drawn: one polite, atomic status with the sr-only class and the text Page N of M", async () => {
    const user = userEvent.setup();
    render(<Question count={3} />);
    const status = screen.getByText("Page 1 of 3");

    expect(status).toHaveClass("sr-only");
    expect(status).not.toHaveClass("pager__status");
    expect(status).toHaveAttribute("aria-live", "polite");
    expect(status).toHaveAttribute("aria-atomic", "true");
    expect(screen.getAllByText(/^Page \d+ of \d+$/)).toHaveLength(1);

    await user.click(screen.getByRole("button", { name: "Next page" }));

    // the same element changes its text, which is what a live region announces
    expect(screen.getByText("Page 2 of 3")).toBe(status);
  });

  it("on one page a footer function receives no keys, only the position", () => {
    const footer = vi.fn(({ previous, next, status }) => (
      <div>
        <p>A question</p>
        {previous}
        {next}
        <button type="button">Confirm</button>
        {status}
      </div>
    ));
    render(<Pager index={0} count={1} onChange={() => undefined} footer={footer} />);

    const parts = footer.mock.calls[0]![0];
    expect([parts.previous, parts.next]).toEqual([null, null]);
    expect(screen.queryByRole("button", { name: "Previous page" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Next page" })).toBeNull();
    expect(screen.getAllByRole("button").map((key) => key.textContent)).toEqual(["Confirm"]);
    expect(screen.getByText("Page 1 of 1")).toHaveClass("sr-only");
  });

  it("the keys given to a footer are aria-disabled on the first page and the last, keep keyboard focus and keep it after the page turns", async () => {
    const user = userEvent.setup();
    render(<Question count={2} />);
    const previous = screen.getByRole("button", { name: "Previous page" });
    const next = screen.getByRole("button", { name: "Next page" });

    expect(previous).toHaveAttribute("aria-disabled", "true");
    expect(next).toHaveAttribute("aria-disabled", "false");
    previous.focus();
    await user.keyboard("{Enter}");
    expect(screen.getByText("Page 1 of 2")).toBeInTheDocument();
    expect(previous).toHaveFocus();

    next.focus();
    await user.keyboard("{Enter}");

    expect(screen.getByText("Page 2 of 2")).toBeInTheDocument();
    expect(next).toHaveAttribute("aria-disabled", "true");
    expect(previous).toHaveAttribute("aria-disabled", "false");
    expect(next).toHaveFocus();
    await user.keyboard("{Enter}");
    expect(screen.getByText("Page 2 of 2")).toBeInTheDocument();
    expect(next).toHaveFocus();
  });

  it("the keys given to a footer are named after what is paged", () => {
    render(<Question count={2} noun="tracks" />);

    expect(screen.getByRole("button", { name: "Previous tracks" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Next tracks" })).toBeInTheDocument();
    expect(screen.getByText("Tracks 1 of 2")).toHaveClass("sr-only");
  });

  it("Page Up and Page Down change the page while a footer function is given", async () => {
    const user = userEvent.setup();
    render(<Question count={3} />);

    screen.getByRole("button", { name: "Inside" }).focus();
    await user.keyboard("{PageDown}");
    expect(screen.getByText("Page 2 of 3")).toBeInTheDocument();
    await user.keyboard("{PageDown}{PageDown}");
    expect(screen.getByText("Page 3 of 3")).toBeInTheDocument();
    await user.keyboard("{PageUp}");
    expect(screen.getByText("Page 2 of 3")).toBeInTheDocument();
    // from a key inside the footer too: the region is the pager's
    screen.getByRole("button", { name: "Confirm" }).focus();
    await user.keyboard("{PageUp}");
    expect(screen.getByText("Page 1 of 3")).toBeInTheDocument();
  });
});
