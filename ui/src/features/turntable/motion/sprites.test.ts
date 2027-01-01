import manifest from "../../../assets/sprites/manifest.json";

/** The 25 sheets, the `logo` of the welcome page and the 24 the scene draws from: the 19 approved at gate G2, the plate frame, `rings-squash` and `record-size` of G3 round 2, `rings-size` and `spindle` of round 3. */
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
  "logo",
  "plate-frame",
  "record",
  "record-size",
  "rings",
  "rings-size",
  "rings-squash",
  "sheen",
  "spindle",
  "strobe",
  "target-light",
  "titlebar",
];

describe("integrated sprites (task 5.37)", () => {
  it("lists exactly the 25 approved sheets", () => {
    expect(Object.keys(manifest.sheets).sort()).toEqual(SHEETS);
  });

  it("has the frame counts the motion models index into", () => {
    const count = (name: keyof typeof manifest.sheets) => manifest.sheets[name].count;
    // 33 grooves (one per ring radius), the runout, the rest and 3 swing poses (38), then one lifted frame
    // per groove pose (33, R2-D12): frame 38 + k lifts groove pose k.
    expect(count("arm")).toBe(38 + 33);
    // One B2 shadow frame per arm pose (38), then the float of each groove pose (33, R2-D6, frame 38 + k)
    // and the needle-up ground shadow of each (33, R2-D12, frame 71 + k): 104, more than the arm's 71.
    expect(count("arm-shadow")).toBe(38 + 33 + 33);
    expect(count("arm-shadow")).toBe(104);
    // The Drop/Lift key, idle then pressed; the 33 and 45 frames are retired.
    expect(count("keys")).toBe(2);
    // Radii 26 to 58 in steps of 1.
    expect(count("rings")).toBe(33);
    // R2-D8: the rings of the squashed record, 33 radii at each of the two squash widths.
    expect(count("rings-squash")).toBe(66);
    expect(count("cue-lever")).toBe(2);
    expect(count("target-light")).toBe(2);
    expect(count("strobe")).toBe(6);
    expect(count("sheen")).toBe(4);
    // R2-D8: the record squashed to 70 % and 35 % (2), the edge (1), the lift shadows under 100 %, 70 %, 35 % and
    // the edge (4), and the four sheen frames squashed to each width (8): 15.
    expect(count("flip")).toBe(15);
    // R2-D8: the label ring as it is, then squashed to 70 % and 35 % of the label's width (no frame for the edge).
    expect(count("label-ring")).toBe(3);
    // R2-D2, R2-D3 and R3-4: the twelve discs of a record in flight (82 to 123 px), then their twelve label rings.
    expect(count("record-size")).toBe(24);
    // R3-1: one 1 px circle per diameter, 34 to 115, shared by every disc size.
    expect(count("rings-size")).toBe(82);
    // R3-2: the spindle, one 5 x 5 frame, a fixed layer under every record.
    expect(count("spindle")).toBe(1);
    expect(manifest.sheets.spindle.frame).toEqual({ w: 5, h: 5 });
  });
});
