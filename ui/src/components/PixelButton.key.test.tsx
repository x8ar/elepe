import { render, screen } from "@testing-library/react";

import {
  TextMetricsContext,
  textMetricsValue,
} from "../features/window/TextMetricsContext";
import { KEY_SIDE_CHROME, type Face } from "../features/window/textMetrics";
import { IconKey } from "./IconKey";
import { PixelButton } from "./PixelButton";

/** The words on the keys of the app: a short one, the longest, the paging keys and a side. */
const LABELS = ["Flip", "Close", "Confirm", "Cancel", "History", "Log out", "Try again", "<", ">", "Side C"];

const SCALES = [2, 3, 4];
const FACES: Face[] = ["pixel", "accessible"];

/** The width the key is asked to be, in art pixels, from its `--key-w` custom property. */
const keyWidth = (button: HTMLElement) => Number(button.style.getPropertyValue("--key-w"));

describe("key widths (G3 F15)", () => {
  it.each(SCALES.flatMap((scale) => FACES.map((face) => [scale, face] as const)))(
    "every key width is a whole number of art px at %ix in the %s face",
    (scale, face) => {
      const value = textMetricsValue(scale, face);
      render(
        <TextMetricsContext.Provider value={value}>
          {LABELS.map((label) => (
            <PixelButton key={label}>{label}</PixelButton>
          ))}
        </TextMetricsContext.Provider>,
      );

      for (const label of LABELS) {
        const width = keyWidth(screen.getByRole("button", { name: label }));
        // Whole, and the label and the key's border and padding fit in it with less than a pixel to spare.
        expect(Number.isInteger(width), `${label}: ${width}`).toBe(true);
        expect(width).toBeGreaterThanOrEqual(value.metrics.width(label) + KEY_SIDE_CHROME);
        expect(width).toBeLessThan(value.metrics.width(label) + KEY_SIDE_CHROME + 1);
      }
    },
  );

  it("rounds the Flip key, 22.667 art px wide at 3x in the pixel face, up to the grid", () => {
    const value = textMetricsValue(3, "pixel");
    expect(value.metrics.width("Flip") + KEY_SIDE_CHROME).not.toBeCloseTo(
      Math.round(value.metrics.width("Flip") + KEY_SIDE_CHROME),
      3,
    );
    render(<PixelButton>Flip</PixelButton>);

    expect(keyWidth(screen.getByRole("button", { name: "Flip" }))).toBe(
      Math.ceil(value.metrics.width("Flip")) + KEY_SIDE_CHROME,
    );
  });

  it("keeps the style a caller gives and adds the width to it", () => {
    render(<PixelButton style={{ color: "red" }}>Close</PixelButton>);
    const button = screen.getByRole("button", { name: "Close" });

    expect(button.style.color).toBe("red");
    expect(keyWidth(button)).toBeGreaterThan(0);
  });

  it("leaves a key that is not one plain word alone: the icon key is whole already", () => {
    render(<IconKey icon="back" label="Put back in the sleeve" />);

    expect(screen.getByRole("button").style.getPropertyValue("--key-w")).toBe("");
  });
});
