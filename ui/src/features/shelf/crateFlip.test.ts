import { textMetrics, type Face } from "../window/textMetrics";
import { crateLayout } from "./crateLayout";
import { crateFlip, FLIP_FRAMES, PROTOTYPE_DROPS, PROTOTYPE_PICTURE } from "./crateFlip";

// The frames of one flip (R2-D1, variant A), measured from the approved prototype `60-crate.gif` (see apply-progress.md,
// "the frame plan measured from 60-crate.gif"): six ticks of the 12 fps clock, the sleeve's top 10, 28, 52, 76, 96 and 108
// px below the cover button's top on a 108 px picture. The numbers are floors with slack: more ticks or a longer hold are
// allowed, fewer or shorter fail.

const EVERY_SET: { name: string; picture: number }[] = (
  [
    [3, "pixel"],
    [2, "pixel"],
    [4, "pixel"],
    [3, "accessible"],
    [2, "accessible"],
    [4, "accessible"],
  ] as [number, Face][]
).map(([scale, face]) => ({
  name: `${scale}x ${face}`,
  picture: crateLayout(textMetrics(scale, face)).picture.w,
}));

describe("crateFlip: the frames of one flip", () => {
  it("is 6 frames, as the prototype's: a floor of 6 ticks of the 12 fps clock (0.5 s)", () => {
    expect(FLIP_FRAMES).toBe(6);
    expect(crateFlip("next", 108)).toHaveLength(6);
    expect(crateFlip("previous", 108)).toHaveLength(6);
  });

  it("next: the front sleeve drops 10, 28, 52, 76, 96 and 108 px below the button's top, as measured from the gif", () => {
    expect(PROTOTYPE_PICTURE).toBe(108);
    expect(PROTOTYPE_DROPS).toEqual([10, 28, 52, 76, 96, 108]);
    expect(crateFlip("next", 108).map((frame) => frame.drop)).toEqual([10, 28, 52, 76, 96, 108]);
  });

  it("next moves the sleeve that leaves, over the cover that arrives, which is in place from the first frame", () => {
    for (const frame of crateFlip("next", 108)) {
      expect(frame.moving).toBe("leaving");
      expect(frame.under).toBe("arriving");
    }
  });

  it("previous: the sleeve that arrives rises over the one that was current, and is the exact reverse of next, frame for frame", () => {
    const next = crateFlip("next", 108);
    const previous = crateFlip("previous", 108);

    for (const frame of previous) {
      expect(frame.moving).toBe("arriving");
      expect(frame.under).toBe("leaving");
    }
    expect(previous.map((frame) => frame.drop)).toEqual([...next.map((frame) => frame.drop)].reverse());
    expect(previous.map((frame) => frame.drop)).toEqual([108, 96, 76, 52, 28, 10]);
  });

  it("the title is the leaving album's on every frame but the last, and the arriving album's on the last, either way", () => {
    for (const direction of ["next", "previous"] as const) {
      const frames = crateFlip(direction, 108);

      expect(frames.slice(0, -1).map((frame) => frame.title)).toEqual(Array(5).fill("leaving"));
      expect(frames.at(-1)!.title).toBe("arriving");
    }
  });

  it("is the same for both directions apart from which sleeve moves and the order: one sleeve moves on every frame, and none ever moves sideways", () => {
    for (const direction of ["next", "previous"] as const) {
      for (const frame of crateFlip(direction, 108)) {
        expect(Object.keys(frame).sort()).toEqual(["drop", "moving", "title", "under"]);
        // no horizontal offset exists in a frame: nothing to drift
        expect(frame).not.toHaveProperty("x");
        expect(frame).not.toHaveProperty("dx");
      }
    }
  });

  it.each(EVERY_SET)("every position is a whole art pixel and the steps are strictly ordered at $name (picture $picture)", ({ picture }) => {
    const next = crateFlip("next", picture).map((frame) => frame.drop);

    for (const drop of next) expect(Number.isInteger(drop)).toBe(true);
    for (let i = 1; i < next.length; i += 1) expect(next[i]!).toBeGreaterThan(next[i - 1]!);
    expect(crateFlip("previous", picture).map((frame) => frame.drop)).toEqual([...next].reverse());
  });

  it.each(EVERY_SET)("the sleeve never starts above the button and keeps 3 rows showing on its lowest frame at $name", ({ picture }) => {
    const drops = crateFlip("next", picture).map((frame) => frame.drop);
    // the button is the picture and its 1 px edge on each side; the clip is through the ledge's top row, 1 row below it
    const visible = (drop: number) => picture + 2 + 1 - drop;

    expect(Math.min(...drops)).toBeGreaterThan(0);
    expect(visible(Math.max(...drops))).toBe(3);
    expect(visible(Math.min(...drops))).toBeGreaterThan(visible(Math.max(...drops)));
  });

  it("is the gif's own list at the 108 px of the prototype and scaled, whole, to the other covers", () => {
    // 88 px at 2x and 4x pixel, 104 at 3x accessible, 84 at 2x and 4x accessible
    expect(crateFlip("next", 88).map((frame) => frame.drop)).toEqual([8, 23, 42, 62, 78, 88]);
    expect(crateFlip("next", 104).map((frame) => frame.drop)).toEqual([10, 27, 50, 73, 92, 104]);
    expect(crateFlip("next", 84).map((frame) => frame.drop)).toEqual([8, 22, 40, 59, 75, 84]);
  });

  it("is pure: a new array each time, and a frame is never shared between runs", () => {
    const a = crateFlip("next", 108);
    const b = crateFlip("next", 108);

    expect(a).toEqual(b);
    expect(a).not.toBe(b);
    (a[0] as { drop: number }).drop = -1;
    expect(crateFlip("next", 108)[0]!.drop).toBe(10);
  });
});
