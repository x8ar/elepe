import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { DropLiftKey, type Transport } from "./DropLiftKey";

const transport: Transport = { label: "Lift the needle", pending: "Lifting the needle…", run: vi.fn() };
const key = () => screen.getByRole("button", { name: "Lift the needle" });
const frame = () => key().style.getPropertyValue("--frame");

describe("DropLiftKey", () => {
  it("draws the idle frame at rest", () => {
    render(<DropLiftKey transport={transport} />);

    expect(frame()).toBe("0");
  });

  it("a pulsing key draws the pressed frame (--frame 1) and is the same button: same name, no aria-pressed, same focus", async () => {
    const user = userEvent.setup();
    const { rerender } = render(<DropLiftKey transport={transport} />);
    await user.tab();
    expect(key()).toHaveFocus();

    rerender(<DropLiftKey transport={transport} pulsing />);

    expect(frame()).toBe("1");
    expect(key()).not.toHaveAttribute("aria-pressed");
    expect(key()).toHaveAccessibleName("Lift the needle");
    expect(key()).toHaveFocus();
    expect(screen.getAllByRole("button")).toHaveLength(1);

    rerender(<DropLiftKey transport={transport} pulsing={false} />);
    expect(frame()).toBe("0");
  });

  it("a pulse does not press the key: no command runs", () => {
    const run = vi.fn();
    render(<DropLiftKey transport={{ ...transport, run }} pulsing />);

    expect(run).not.toHaveBeenCalled();
  });

  it("the pressed frame still shows while held by the pointer or by Enter and Space", () => {
    render(<DropLiftKey transport={transport} />);

    fireEvent.pointerDown(key());
    expect(frame()).toBe("1");
    fireEvent.pointerUp(key());
    expect(frame()).toBe("0");

    for (const pressed of ["Enter", " "]) {
      fireEvent.keyDown(key(), { key: pressed });
      expect(frame()).toBe("1");
      fireEvent.keyUp(key(), { key: pressed });
      expect(frame()).toBe("0");
    }
  });

  it("the pressed frame stays while it is held even if the pulse ends", () => {
    const { rerender } = render(<DropLiftKey transport={transport} pulsing />);

    fireEvent.pointerDown(key());
    rerender(<DropLiftKey transport={transport} pulsing={false} />);

    expect(frame()).toBe("1");
  });
});
