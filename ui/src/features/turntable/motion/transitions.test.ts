import { snapshot } from "../testFixtures";
import { ARM_ANGLES, REST_POSE, RUNOUT_POSE, armTuple, type ArmTuple } from "./frames";
import {
  FRAME_MS,
  MAX_SWING_FRAMES,
  armPath,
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

const lifted = (pose: number): ArmTuple => ({ pose, shadow: 3, lever: "up", light: "on" });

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
  it("shows every frame lifted: shadow 3, lever up, light on", () => {
    for (const frame of swingFrames(REST_POSE, 11)) expect(frame).toEqual(lifted(frame.pose));
  });

  it("is empty when the arm is already on the pose", () => {
    expect(swingFrames(6, 6)).toEqual([]);
  });

  it("ends on the target pose and takes at most 8 frames", () => {
    const trips = [
      [REST_POSE, 11],
      [11, REST_POSE],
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
    const angles = swingFrames(REST_POSE, 11).map((frame) => ARM_ANGLES[frame.pose] ?? 0);
    for (let i = 1; i < angles.length; i++) {
      expect(angles[i]!).toBeGreaterThanOrEqual(angles[i - 1]!);
    }
  });

  it("eases: a long trip takes 8 frames and starts and ends slowly", () => {
    const poses = swingFrames(REST_POSE, 11).map((frame) => frame.pose);
    expect(poses).toHaveLength(MAX_SWING_FRAMES);
    // A linear trip would have left the rest pose by the first frame.
    expect(poses[0]).toBe(REST_POSE);
  });

  it("holds the pose while the eased angle has not reached the next one", () => {
    const poses = swingFrames(REST_POSE, 0).map((frame) => frame.pose);
    expect(poses.length).toBeGreaterThan(new Set(poses).size);
  });

  it("swings back toward the rest without leaving the range of the trip", () => {
    const back = swingFrames(5, REST_POSE);
    const angles = back.map((frame) => ARM_ANGLES[frame.pose] ?? 0);
    for (let i = 1; i < angles.length; i++) {
      expect(angles[i]!).toBeLessThanOrEqual(angles[i - 1]!);
    }
    expect(back.at(-1)?.pose).toBe(REST_POSE);
    expect(Math.min(...angles)).toBe(ARM_ANGLES[REST_POSE]);
  });
});

describe("settleFrames and liftFrames", () => {
  it("the drop closes the shadow 3, 2, 0 and puts the lever down on the last frame", () => {
    expect(settleFrames(6)).toEqual([
      { pose: 6, shadow: 3, lever: "up", light: "on" },
      { pose: 6, shadow: 2, lever: "up", light: "on" },
      { pose: 6, shadow: 0, lever: "down", light: "off" },
    ]);
  });

  it("the lift is the drop in reverse: shadow 0, 2, 3, lever up, light on", () => {
    expect(liftFrames(6)).toEqual([...settleFrames(6)].reverse());
  });
});

describe("armPath", () => {
  it("drop: swing to the groove lifted, then three settling frames (at most 11)", () => {
    const path = armPath(armTuple("cued", null), armTuple("playing", 0.5));
    expect(path.length).toBeLessThanOrEqual(MAX_SWING_FRAMES + 3);
    expect(path.slice(-3)).toEqual(settleFrames(6));
    const swing = path.slice(0, -3);
    expect(swing.length).toBeGreaterThan(0);
    expect(swing.every((frame) => frame.lever === "up" && frame.shadow === 3)).toBe(true);
  });

  it("drop without a swing when the arm is already over the groove", () => {
    expect(armPath(armTuple("needle_up", 0.5), armTuple("playing", 0.5))).toEqual(settleFrames(6));
  });

  it("lift: in place, three frames", () => {
    expect(armPath(armTuple("playing", 0.5), armTuple("needle_up", 0.5))).toEqual(liftFrames(6));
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

  it("uses only the shadows 0, 2 and 3", () => {
    for (const frame of armPath(armTuple("runout", 1), armTuple("playing", 0))) {
      expect([0, 2, 3]).toContain(frame.shadow);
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

  it("flip turns the record over while the arm goes back to rest", () => {
    const steps = sequenceFor("flip", armTuple("runout", 1), rest);
    const frames = steps.map((step) => step.flip).filter((frame) => frame !== null);
    expect(frames).toEqual([0, 1, 2, 3, 4, 5]);
    expect(steps.at(-1)).toEqual({ arm: rest, slide: 0, flip: null });
  });

  it("gives the final step at once with reduced motion", () => {
    const to = armTuple("playing", 0.5);
    expect(sequenceFor("drop", rest, to, true)).toEqual([{ arm: to, slide: 0, flip: null }]);
    expect(sequenceFor("eject", to, rest, true)).toEqual([{ arm: rest, slide: 1, flip: null }]);
    expect(sequenceFor("flip", armTuple("runout", 1), rest, true)).toEqual([
      { arm: rest, slide: 0, flip: null },
    ]);
  });

  it("always has at least one step", () => {
    expect(sequenceFor("swing", rest, rest)).toEqual([{ arm: rest, slide: 0, flip: null }]);
  });
});
