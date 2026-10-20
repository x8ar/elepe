import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { layers } from "../features/turntable/scene/layout";
import { Display } from "./Display";
import { FocusRing } from "./FocusRing";
import { Panel } from "./Panel";
import { PixelButton } from "./PixelButton";
import { placed } from "./placed";

describe("placed", () => {
  it("turns a rectangle into unitless art-pixel custom properties", () => {
    expect(placed({ x: 10, y: 20, w: 180, h: 40 })).toEqual({
      "--x": 10,
      "--y": 20,
      "--w": 180,
      "--h": 40,
    });
  });
});

describe("PixelButton", () => {
  it("is a real button that reports presses and keeps its type", async () => {
    const user = userEvent.setup();
    const press = vi.fn();
    render(<PixelButton onClick={press}>Drop the needle</PixelButton>);

    const button = screen.getByRole("button", { name: "Drop the needle" });
    expect(button).toHaveAttribute("type", "button");
    expect(button).toHaveClass("pixel-button");
    await user.click(button);
    await user.keyboard("{Enter} ");

    expect(press).toHaveBeenCalledTimes(3);
  });

  it("passes aria attributes and disabled through, and does not fire when disabled", async () => {
    const user = userEvent.setup();
    const press = vi.fn();
    render(
      <PixelButton disabled aria-current="true" onClick={press}>
        Side B
      </PixelButton>,
    );

    const button = screen.getByRole("button", { name: "Side B" });
    await user.click(button);

    expect(button).toBeDisabled();
    expect(button).toHaveAttribute("aria-current", "true");
    expect(press).not.toHaveBeenCalled();
  });

  it("forwards a ref to the button element", () => {
    let seen: HTMLButtonElement | null = null;
    render(
      <PixelButton
        ref={(el) => {
          seen = el;
        }}
      >
        Go
      </PixelButton>,
    );

    expect(seen).toBe(screen.getByRole("button", { name: "Go" }));
  });
});

describe("Panel", () => {
  it("holds its children and carries the role and name it is given", () => {
    render(
      <Panel role="region" aria-label="Your shelf">
        <p>inside</p>
      </Panel>,
    );

    expect(screen.getByRole("region", { name: "Your shelf" })).toContainElement(
      screen.getByText("inside"),
    );
  });

  it("is placed by a layout rectangle when it is given one", () => {
    render(<Panel rect={layers.sleeveBack} data-testid="panel" />);

    const panel = screen.getByTestId("panel");
    expect(panel).toHaveStyle({
      "--x": String(layers.sleeveBack.x),
      "--w": String(layers.sleeveBack.w),
    });
    expect(panel).toHaveClass("placed");
  });
});

describe("Display", () => {
  it("sits on the display rectangle of layout.json", () => {
    render(<Display data-testid="display">text</Display>);

    const display = screen.getByTestId("display");
    expect(display).toHaveStyle({ "--x": String(layers.display.x), "--h": String(layers.display.h) });
    expect(display).toHaveClass("display", "placed");
  });

  it("keeps its content in a body above the background", () => {
    render(<Display>text</Display>);

    const body = screen.getByText("text");
    expect(body).toHaveClass("display__body");
  });
});

describe("FocusRing", () => {
  it("wraps the control and adds nothing to the tab order or the accessibility tree", async () => {
    const user = userEvent.setup();
    render(
      <FocusRing>
        <button type="button">Inside</button>
      </FocusRing>,
    );

    await user.tab();

    expect(screen.getByRole("button", { name: "Inside" })).toHaveFocus();
    expect(screen.getByRole("button", { name: "Inside" }).parentElement).toHaveClass("focus-ring");
    expect(screen.getAllByRole("button")).toHaveLength(1);
  });

  it("can be placed on a layout rectangle", () => {
    render(
      <FocusRing rect={layers.volume} data-testid="ring">
        <span />
      </FocusRing>,
    );

    expect(screen.getByTestId("ring")).toHaveStyle({ "--x": String(layers.volume.x) });
  });
});
