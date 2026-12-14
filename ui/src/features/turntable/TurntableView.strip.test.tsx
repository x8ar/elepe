import { render, screen } from "@testing-library/react";

import { reduceMotion, restoreMotion, snapshot, twoSides } from "./testFixtures";
import { TurntableView } from "./TurntableView";

beforeEach(reduceMotion);
afterEach(restoreMotion);

describe("the keys of the strip (G3 F22)", () => {
  it("are all bevel keys of the one family: the word key and the icon key sit together in the strip", () => {
    const { container } = render(
      <TurntableView
        state={{
          kind: "record",
          snapshot: snapshot({ phase: "runout", has_next_side: true, side: 0, track: 2 }),
          at: 0,
          sides: twoSides,
          notice: null,
        }}
        now={0}
        onDrop={() => undefined}
        onChooseSide={() => undefined}
        onChooseTrack={() => undefined}
        onLift={() => undefined}
        onFlip={() => undefined}
        onEject={() => undefined}
      />,
    );
    const strip = container.querySelector(".turntable__actions")!;
    const keys = [...strip.querySelectorAll("button")];

    expect(keys.map((key) => key.getAttribute("aria-label"))).toEqual([
      "Flip: turn the record over",
      "Put back in the sleeve",
    ]);
    for (const key of keys) expect(key).toHaveClass("pixel-button");
    expect(screen.getByRole("button", { name: /^Flip/ })).toHaveTextContent("Flip");
  });
});
