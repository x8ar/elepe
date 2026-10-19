import manifest from "../../../assets/sprites/manifest.json";

/** The 19 sheets the scene draws from, all approved at gate G2. */
const SHEETS = [
  "arm",
  "arm-base",
  "arm-shadow",
  "bevel",
  "chassis",
  "cue-lever",
  "display-frame",
  "fader-cap",
  "flip",
  "icons",
  "keys",
  "label-ring",
  "lid",
  "record",
  "rings",
  "sheen",
  "strobe",
  "target-light",
  "titlebar",
];

describe("integrated sprites (task 5.37)", () => {
  it("lists exactly the 19 approved sheets", () => {
    expect(Object.keys(manifest.sheets).sort()).toEqual(SHEETS);
  });

  it("has the frame counts the motion models index into", () => {
    const count = (name: keyof typeof manifest.sheets) => manifest.sheets[name].count;
    // 12 grooves, the runout, the rest and 3 swing poses.
    expect(count("arm")).toBe(17);
    // Lifted 2 then lifted 3, one frame per arm pose each.
    expect(count("arm-shadow")).toBe(2 * count("arm"));
    // Radii 26 to 58 in steps of 1.
    expect(count("rings")).toBe(33);
    expect(count("cue-lever")).toBe(2);
    expect(count("target-light")).toBe(2);
    expect(count("strobe")).toBe(6);
    expect(count("sheen")).toBe(4);
  });
});
