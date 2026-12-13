import { FLIP_FRAMES, SQUASH_WIDTHS } from "../../../../scripts/art/sheets/flip.mjs";
import { SHEEN_FRAMES } from "../../../../scripts/art/sheets/sheen.mjs";
import manifest from "../../../assets/sprites/manifest.json";
import {
  SQUASH_STEPS,
  flipBodyFrame,
  flipShadowFrame,
  flipSheenFrame,
  labelFactor,
  labelRingFrame,
  labelShift,
  squashIndex,
} from "./flipFrames";

describe("the frames of the flip sheet (R2-D8)", () => {
  it("the squash steps are the generator's widths, 70 and 35 percent, in the order the sheets use", () => {
    expect(SQUASH_STEPS).toEqual(SQUASH_WIDTHS.map(({ factor }) => Math.round(factor * 100)));
    expect(SQUASH_STEPS).toEqual([70, 35]);
    expect(SQUASH_STEPS.map(squashIndex)).toEqual([0, 1]);
  });

  it("the bodies and the edge are the first frames: 70 %, 35 %, then the edge", () => {
    expect(flipBodyFrame(70)).toBe(FLIP_FRAMES.body);
    expect(flipBodyFrame(35)).toBe(FLIP_FRAMES.body + 1);
    expect(flipBodyFrame("edge")).toBe(FLIP_FRAMES.edge);
  });

  it("the shadows follow, one per width: 100 %, 70 %, 35 % and the edge", () => {
    expect([100, 70, 35, "edge"].map((width) => flipShadowFrame(width as 100 | 70 | 35 | "edge"))).toEqual([
      FLIP_FRAMES.shadow,
      FLIP_FRAMES.shadow + 1,
      FLIP_FRAMES.shadow + 2,
      FLIP_FRAMES.shadow + 3,
    ]);
  });

  it("the sheen overlays are the last eight: the four sheen frames at 70 %, then the four at 35 %", () => {
    for (const width of SQUASH_STEPS) {
      for (let k = 0; k < SHEEN_FRAMES.length; k++) {
        expect(flipSheenFrame(width, k)).toBe(FLIP_FRAMES.sheen + squashIndex(width) * SHEEN_FRAMES.length + k);
      }
    }
  });

  it("every frame it names is a frame the built sheet holds, and none is named twice", () => {
    const named = [
      ...SQUASH_STEPS.map(flipBodyFrame),
      flipBodyFrame("edge"),
      ...([100, 70, 35, "edge"] as const).map(flipShadowFrame),
      ...SQUASH_STEPS.flatMap((width) => SHEEN_FRAMES.map((_, k) => flipSheenFrame(width, k))),
    ];
    expect(new Set(named).size).toBe(named.length);
    expect(Math.max(...named)).toBe(manifest.sheets.flip.count - 1);
    expect(named.length).toBe(manifest.sheets.flip.count);
  });

  it("the label squashes by the body's factor and takes the frame of the same width in the label-ring sheet", () => {
    const widths = [100, ...SQUASH_STEPS] as const;
    expect(widths.map((width) => labelFactor(width))).toEqual([1, ...SQUASH_WIDTHS.map(({ factor }) => factor)]);
    expect(widths.map((width) => labelRingFrame(width))).toEqual([0, 1, 2]);
    expect(labelRingFrame(100)).toBe(0);
    expect(manifest.sheets["label-ring"].count).toBe(3);
  });

  it("the label stays where it is at 100 % and sits half an art pixel left at 70 % and 35 %, on the middle of the squashed hole", () => {
    expect([100, 70, 35].map((width) => labelShift(width as 100 | 70 | 35))).toEqual([0, -0.5, -0.5]);
  });
});
