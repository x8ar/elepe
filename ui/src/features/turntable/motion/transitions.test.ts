import { snapshot } from "../testFixtures";
import { ARM_ANGLES, REST_POSE, RUNOUT_POSE, armTuple, type ArmTuple } from "./frames";
import {
  FRAME_MS,
  MAX_SWING_FRAMES,
  armPath,
  incomingAt,
  liftFrames,
  sequenceFor,
  settleFrames,
  swingFrames,
  transitionFor,
} from "./transitions";

const idle = snapshot({ phase: "idle", album_id: null, side: null, track: null });
const cued = snapshot({ phase: "cued", track: null, track_ms: null, side_ms: null });
const playing = snapshot({ phase: "playing" });
const needleUp = snapshot({ phase: "needle_up" });
const runout = snapshot({ phase: "runout" });

const lifted = (pose: number): ArmTuple => ({ pose, lifted: false, lever: "up", light: "on" });

describe("transitionFor", () => {
  it("has nothing to play for the first snapshot or an unchanged state", () => {
    expect(transitionFor(null, playing)).toBeNull();
    expect(transitionFor(idle, idle)).toBeNull();
    expect(transitionFor(playing, playing)).toBeNull();
    const nextTrack = snapshot({ phase: "playing", track: 1, track_ms: 5 });
    expect(transitionFor(playing, nextTrack)).toBeNull();
  });

  it("loads a record onto an empty platter and ejects it", () => {
    expect(transitionFor(idle, cued)).toBe("load");
    expect(transitionFor(cued, idle)).toBe("eject");
    expect(transitionFor(playing, idle)).toBe("eject");
  });

  it("loads again when another album takes the platter", () => {
    expect(transitionFor(playing, snapshot({ phase: "cued", album_id: "a2" }))).toBe("load");
  });

  it("flips when the side changes on the same record", () => {
    expect(transitionFor(runout, snapshot({ phase: "cued", side: 1 }))).toBe("flip");
    expect(transitionFor(playing, snapshot({ phase: "playing", side: 1 }))).toBe("flip");
  });

  it("flips for the other side of the same disc and changes the disc for another one (G3 D3)", () => {
    const disc = (side: number) => Math.floor(side / 2) + 1;
    const on = (side: number) => snapshot({ phase: "cued", side });

    expect(transitionFor(snapshot({ phase: "cued", side: 0 }), on(1), disc)).toBe("flip");
    expect(transitionFor(snapshot({ phase: "cued", side: 3 }), on(2), disc)).toBe("flip");
    expect(transitionFor(snapshot({ phase: "cued", side: 0 }), on(2), disc)).toBe("changeDisc");
    expect(transitionFor(runout, on(2), disc)).toBe("changeDisc");
    expect(transitionFor(snapshot({ phase: "cued", side: 2 }), on(1), disc)).toBe("changeDisc");
    // a disc nobody knows is a flip, as before
    expect(transitionFor(runout, on(2), () => null)).toBe("flip");
  });

  it("drops the needle when playing starts", () => {
    expect(transitionFor(cued, playing)).toBe("drop");
    expect(transitionFor(needleUp, playing)).toBe("drop");
  });

  it("lifts the needle when playing stops with the needle up", () => {
    expect(transitionFor(playing, needleUp)).toBe("lift");
  });

  it("swings the arm back to rest on a new choice", () => {
    expect(transitionFor(needleUp, cued)).toBe("swing");
    expect(transitionFor(runout, cued)).toBe("swing");
  });

  it("leaves the arm to the progress when the record runs into the runout", () => {
    expect(transitionFor(playing, runout)).toBeNull();
  });
});

describe("swingFrames", () => {
  it("shows every frame lifted: lever up, light on", () => {
    for (const frame of swingFrames(REST_POSE, 32)) expect(frame).toEqual(lifted(frame.pose));
  });

  it("is empty when the arm is already on the pose", () => {
    expect(swingFrames(6, 6)).toEqual([]);
  });

  it("ends on the target pose and takes at most 8 frames", () => {
    const trips = [
      [REST_POSE, 32],
      [32, REST_POSE],
      [RUNOUT_POSE, REST_POSE],
      [REST_POSE, 0],
      [3, 4],
    ] as const;
    for (const [from, to] of trips) {
      const frames = swingFrames(from, to);
      expect(frames.length).toBeGreaterThan(0);
      expect(frames.length).toBeLessThanOrEqual(MAX_SWING_FRAMES);
      expect(frames.at(-1)?.pose).toBe(to);
    }
  });

  it("moves toward the target without going back", () => {
    const angles = swingFrames(REST_POSE, 32).map((frame) => ARM_ANGLES[frame.pose] ?? 0);
    for (let i = 1; i < angles.length; i++) {
      expect(angles[i]!).toBeGreaterThanOrEqual(angles[i - 1]!);
    }
  });

  it("eases: a long trip takes 8 frames and starts and ends slowly", () => {
    const poses = swingFrames(REST_POSE, 32).map((frame) => frame.pose);
    expect(poses).toHaveLength(MAX_SWING_FRAMES);
    // A linear trip would have left the rest pose by the first frame.
    expect(poses[0]).toBe(REST_POSE);
  });

  it("holds the pose while the eased angle has not reached the next one", () => {
    const poses = swingFrames(REST_POSE, 0).map((frame) => frame.pose);
    expect(poses.length).toBeGreaterThan(new Set(poses).size);
  });

  it("swings back toward the rest without leaving the range of the trip", () => {
    const back = swingFrames(16, REST_POSE);
    const angles = back.map((frame) => ARM_ANGLES[frame.pose] ?? 0);
    for (let i = 1; i < angles.length; i++) {
      expect(angles[i]!).toBeLessThanOrEqual(angles[i - 1]!);
    }
    expect(back.at(-1)?.pose).toBe(REST_POSE);
    expect(Math.min(...angles)).toBe(ARM_ANGLES[REST_POSE]);
  });
});

describe("settleFrames and liftFrames", () => {
  it("the drop holds the pose lifted for two frames and puts the lever down on the last one; the shadow never changes", () => {
    expect(settleFrames(16)).toEqual([
      { pose: 16, lifted: false, lever: "up", light: "on" },
      { pose: 16, lifted: false, lever: "up", light: "on" },
      { pose: 16, lifted: false, lever: "down", light: "off" },
    ]);
  });

  it("the lift raises the lever and lights the lamp on its first frame, then holds the pose", () => {
    expect(liftFrames(16)).toEqual([lifted(16), lifted(16), lifted(16)]);
  });
});

describe("armPath", () => {
  it("drop: swing to the groove lifted, then three settling frames (at most 11)", () => {
    const path = armPath(armTuple("cued", null), armTuple("playing", 0.5));
    expect(path.length).toBeLessThanOrEqual(MAX_SWING_FRAMES + 3);
    expect(path.slice(-3)).toEqual(settleFrames(16));
    const swing = path.slice(0, -3);
    expect(swing.length).toBeGreaterThan(0);
    expect(swing.every((frame) => frame.lever === "up" && frame.light === "on")).toBe(true);
  });

  it("drop without a swing when the arm is already over the groove", () => {
    expect(armPath(armTuple("needle_up", 0.5), armTuple("playing", 0.5))).toEqual(settleFrames(16));
  });

  it("lift: in place, three frames", () => {
    expect(armPath(armTuple("playing", 0.5), armTuple("needle_up", 0.5))).toEqual(liftFrames(16));
  });

  it("lifts first when the arm has to travel from the record", () => {
    const path = armPath(armTuple("runout", 1), armTuple("cued", null));
    expect(path.slice(0, 3)).toEqual(liftFrames(RUNOUT_POSE));
    expect(path.at(-1)).toEqual(armTuple("cued", null));
  });

  it("does nothing when the arm is already where it should be", () => {
    expect(armPath(armTuple("cued", null), armTuple("cued", null))).toEqual([]);
  });

  it("changes the light only with the lever", () => {
    const paths = [
      armPath(armTuple("cued", null), armTuple("playing", 1)),
      armPath(armTuple("playing", 0.2), armTuple("needle_up", 0.2)),
      armPath(armTuple("runout", 1), armTuple("cued", null)),
      armPath(armTuple("playing", 0.5), armTuple("cued", null)),
    ];
    for (const path of paths) {
      for (let i = 1; i < path.length; i++) {
        const [before, after] = [path[i - 1]!, path[i]!];
        expect(after.light !== before.light).toBe(after.lever !== before.lever);
      }
    }
  });

  it("carries no shadow level in any frame: the B2 shadow does not change during a drop or a lift", () => {
    for (const frame of armPath(armTuple("runout", 1), armTuple("playing", 0))) {
      expect(Object.keys(frame).sort()).toEqual(["lever", "lifted", "light", "pose"]);
    }
  });
});

describe("sequenceFor", () => {
  const rest = armTuple("cued", null);

  it("runs at 12 frames a second", () => {
    expect(FRAME_MS).toBeCloseTo(1000 / 12, 6);
  });

  it("ends on the arm of the new state", () => {
    const to = armTuple("playing", 0.25);
    expect(sequenceFor("drop", rest, to).at(-1)).toEqual({ arm: to, slide: 0, flip: null });
  });

  it("load slides the record in with the arm parked", () => {
    const steps = sequenceFor("load", rest, rest);
    expect(steps.length).toBeGreaterThan(1);
    expect(steps[0]!.slide).toBeGreaterThan(0.5);
    expect(steps.at(-1)!.slide).toBe(0);
    expect(steps.every((step) => step.arm.pose === REST_POSE)).toBe(true);
    const slides = steps.map((step) => step.slide);
    expect(slides).toEqual([...slides].sort((a, b) => b - a));
  });

  it("eject lifts the arm clear, then slides the record out", () => {
    const steps = sequenceFor("eject", armTuple("playing", 0.5), rest);
    expect(steps.at(-1)).toEqual({ arm: rest, slide: 1, flip: null });
    const firstSlide = steps.findIndex((step) => step.slide > 0);
    expect(firstSlide).toBeGreaterThan(0);
    expect(steps[firstSlide - 1]!.arm).toEqual(rest);
  });

  it("a side change runs arm back, flip, ready in order", () => {
    const steps = sequenceFor("flip", armTuple("runout", 1), rest);
    const flips = steps.flatMap((step, index) => (step.flip === null ? [] : [index]));
    const armMoves = steps.flatMap((step, index) => (step.arm.pose === REST_POSE ? [] : [index]));

    expect(flips.map((index) => steps[index]!.flip)).toEqual([0, 1, 2, 3, 4, 5]);
    expect(flips).toEqual(flips.map((_, offset) => flips[0]! + offset));
    expect(armMoves.length).toBeGreaterThan(0);
    expect(Math.max(...armMoves)).toBeLessThan(flips[0]!);
    expect(flips.at(-1)).toBeLessThan(steps.length - 1);
    expect(steps.at(-1)).toEqual({ arm: rest, slide: 0, flip: null });
  });

  it.each([
    ["playing", armTuple("playing", 0.5)],
    ["needle up", armTuple("needle_up", 0.5)],
    ["runout", armTuple("runout", 1)],
    ["cued", armTuple("cued", null)],
  ])("the flip does not start while the arm is over the record (from %s)", (_, from) => {
    for (const to of [rest, armTuple("playing", 0)]) {
      const steps = sequenceFor("flip", from, to);
      for (const step of steps.filter((candidate) => candidate.flip !== null)) {
        expect(step.arm).toEqual(rest);
        expect(step.slide).toBe(0);
      }
    }
  });

  it("a disc change plays eject then load and no flip", () => {
    const steps = sequenceFor("changeDisc", armTuple("runout", 1), rest);
    const slides = steps.map((step) => step.slide);
    const out = slides.indexOf(1);
    const lifted = steps.findIndex((step) => step.slide > 0);

    expect(steps.every((step) => step.flip === null)).toBe(true);
    expect(out).toBeGreaterThan(lifted);
    expect(steps.slice(0, lifted).every((step) => step.slide === 0)).toBe(true);
    expect(slides.slice(lifted, out + 1)).toEqual([...slides.slice(lifted, out + 1)].sort((a, b) => a - b));
    expect(slides.slice(out)).toEqual([...slides.slice(out)].sort((a, b) => b - a));
    expect(steps.at(-1)).toEqual({ arm: rest, slide: 0, flip: null });
  });

  it("tells the step the incoming side shows from: the first flip frame, the first load step", () => {
    const flip = sequenceFor("flip", armTuple("runout", 1), rest);
    expect(incomingAt("flip", flip)).toBe(flip.findIndex((step) => step.flip !== null));
    expect(incomingAt("flip", flip)).toBeGreaterThan(0);

    const disc = sequenceFor("changeDisc", armTuple("runout", 1), rest);
    const at = incomingAt("changeDisc", disc);
    expect(disc[at - 1]!.slide).toBe(1);
    expect(disc[at]!.slide).toBeGreaterThan(0);
    expect(disc[at]!.slide).toBeLessThan(1);

    expect(incomingAt("load", sequenceFor("load", rest, rest))).toBe(0);
  });

  it("gives the final step at once with reduced motion", () => {
    const to = armTuple("playing", 0.5);
    expect(sequenceFor("drop", rest, to, true)).toEqual([{ arm: to, slide: 0, flip: null }]);
    expect(sequenceFor("eject", to, rest, true)).toEqual([{ arm: rest, slide: 1, flip: null }]);
    expect(sequenceFor("flip", armTuple("runout", 1), rest, true)).toEqual([
      { arm: rest, slide: 0, flip: null },
    ]);
    expect(sequenceFor("changeDisc", armTuple("runout", 1), rest, true)).toEqual([
      { arm: rest, slide: 0, flip: null },
    ]);
  });

  it("always has at least one step", () => {
    expect(sequenceFor("swing", rest, rest)).toEqual([{ arm: rest, slide: 0, flip: null }]);
  });
});
