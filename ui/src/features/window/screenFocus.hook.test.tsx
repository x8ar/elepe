import { render, screen } from "@testing-library/react";
import { useRef } from "react";

import { useScreenFocus } from "./screenFocus";

/** The device with a shelf whose title marquee has a pause key before the cover key, and a strip with the eject key. */
function Device({ onPlatter, cover = true }: { onPlatter: boolean; cover?: boolean }) {
  const device = useRef<HTMLElement>(null);
  useScreenFocus(device, onPlatter);
  return (
    <main ref={device}>
      <section className="device__panel" hidden={onPlatter}>
        <button type="button">Pause the title</button>
        {cover && (
          <button type="button" className="crate__cover">
            Open the sleeve of Alpha
          </button>
        )}
      </section>
      <div className="turntable__actions">
        <button type="button">Put back in the sleeve</button>
      </div>
    </main>
  );
}

describe("useScreenFocus on the shelf", () => {
  it("after Put back in the sleeve focus is on the cover key even when the title marquee has a pause key", () => {
    const { rerender } = render(<Device onPlatter />);
    expect(screen.getByRole("button", { name: "Put back in the sleeve" })).toHaveFocus();

    rerender(<Device onPlatter={false} />);

    expect(screen.getByRole("button", { name: "Open the sleeve of Alpha" })).toHaveFocus();
  });

  it("falls back to the first operable key when the shelf has no cover key", () => {
    const { rerender } = render(<Device onPlatter cover={false} />);

    rerender(<Device onPlatter={false} cover={false} />);

    expect(screen.getByRole("button", { name: "Pause the title" })).toHaveFocus();
  });
});
