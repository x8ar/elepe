import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { snapshot, twoSides } from "../testFixtures";
import { TurntableContainer } from "../TurntableContainer";
import { DIM_TOP, sleeveMaskHalf, sleeveMaskWhole } from "./dimMask";
import { ART_SIZE } from "./layout";
import { SleeveLines } from "./SleeveLines";

const lines = (container: HTMLElement) => container.querySelector<HTMLElement>(".sleeve-lines")!;

describe("SleeveLines", () => {
  it("says the level it draws, and nothing with the sleeve in the bay", () => {
    const { container, rerender } = render(<SleeveLines level="none" />);
    expect(lines(container)).not.toHaveAttribute("data-level");

    rerender(<SleeveLines level="half" />);
    expect(lines(container)).toHaveAttribute("data-level", "half");

    rerender(<SleeveLines level="whole" />);
    expect(lines(container)).toHaveAttribute("data-level", "whole");

    rerender(<SleeveLines level="none" />);
    expect(lines(container)).not.toHaveAttribute("data-level");
  });

  it("holds the mask of each level and the box it is stretched over", () => {
    const { container } = render(<SleeveLines level="whole" />);
    const { style } = lines(container);

    expect(style.getPropertyValue("--lines-half")).toBe(`url("${sleeveMaskHalf()}")`);
    expect(style.getPropertyValue("--lines-whole")).toBe(`url("${sleeveMaskWhole()}")`);
    expect(style.getPropertyValue("--art-w")).toBe(String(ART_SIZE.width));
    expect(style.getPropertyValue("--art-h")).toBe(String(ART_SIZE.height));
    expect(style.getPropertyValue("--dither-top")).toBe(String(DIM_TOP));
  });

  it("is hidden from assistive technology and announces nothing", () => {
    const { container } = render(<SleeveLines level="whole" />);

    expect(lines(container)).toHaveAttribute("aria-hidden", "true");
    expect(lines(container)).toBeEmptyDOMElement();
    expect(lines(container)).not.toHaveAttribute("aria-live");
    expect(lines(container)).not.toHaveAttribute("role");
  });

  it("is not drawn while Settings is open, and is back on close", () => {
    const { container, rerender } = render(<SleeveLines level="whole" settingsOpen />);
    expect(lines(container)).not.toHaveAttribute("data-level");

    rerender(<SleeveLines level="whole" settingsOpen={false} />);
    expect(lines(container)).toHaveAttribute("data-level", "whole");
  });
});

describe("the lines in the turntable", () => {
  beforeEach(() => {
    // Reduced motion: the sleeve is at rest the moment it opens.
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      writable: true,
      value: (query: string) => ({
        matches: query.includes("prefers-reduced-motion"),
        media: query,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
      }),
    });
    const current = snapshot({ phase: "cued", track: null, track_ms: null, side_ms: null });
    mockIPC(
      (command) => {
        if (command.startsWith("plugin:event|")) return undefined;
        return command === "album_sides" ? twoSides : current;
      },
      { shouldMockEvents: true },
    );
  });

  afterEach(() => {
    cleanup();
    Reflect.deleteProperty(window, "matchMedia");
    clearMocks();
  });

  const bay = () => screen.findByRole("button", { name: "Open the back of the sleeve" });
  const follows = (before: Element, after: Element) =>
    (before.compareDocumentPosition(after) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;

  it("lie after the scene and before the deck's text and keys, the sleeve, the panels and the trip", async () => {
    const user = userEvent.setup();
    const { container } = render(<TurntableContainer />);
    await user.click(await bay());

    const layer = lines(container);
    const at = (selector: string) => {
      const found = container.querySelector(selector);
      expect(found, selector).not.toBeNull();
      return found!;
    };
    for (const under of [".scene", ".scene__over"]) expect(follows(at(under), layer), under).toBe(true);
    for (const over of [".turntable", ".drop-lift", ".display", ".plate", ".turntable__fader", ".sleeve-back", ".panel-stage", ".trip"]) {
      expect(follows(layer, at(over)), over).toBe(true);
    }
  });

  it("come with the sleeve, hide under Settings, come back on close and go with the sleeve", async () => {
    const user = userEvent.setup();
    const { container, rerender } = render(<TurntableContainer />);
    const open = await bay();
    expect(lines(container)).not.toHaveAttribute("data-level");

    await user.click(open);
    expect(lines(container)).toHaveAttribute("data-level", "whole");

    rerender(<TurntableContainer settingsOpen />);
    expect(lines(container)).not.toHaveAttribute("data-level");

    rerender(<TurntableContainer settingsOpen={false} />);
    expect(lines(container)).toHaveAttribute("data-level", "whole");

    await user.click(screen.getByRole("button", { name: "Close" }));
    expect(lines(container)).not.toHaveAttribute("data-level");
  });
});
