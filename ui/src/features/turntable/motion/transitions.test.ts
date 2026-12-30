import { snapshot } from "../testFixtures";
import {
  ARM_ANGLES,
  GROOVE_POSES,
  LIFTED_FIRST,
  POSE_COUNT,
  REST_POSE,
  RUNOUT_POSE,
  armTuple,
  shadowFrame,
  type ArmTuple,
} from "./frames";
import { SPIN_DOWN_S } from "./spin";
import { SQUASH_WIDTHS } from "../../../../scripts/art/sheets/flip.mjs";
import { bayCover, type Rect } from "../scene/layout";
import {
  CHANGE_DISC_TICKS,
  COVER_TICKS,
  DIM_TICKS,
  GROW_TICKS,
  HOLD_TICKS,
  LAND_TICKS,
  LOAD_TICKS,
  OUT_TICKS,
  changeDiscTrip,
  ejectTrip,
  loadTrip,
  type Trip,
} from "./trip";
import {
  DROP_TICKS,
  FRAME_MS,
  LIFT_TICKS,
  MAX_SWING_FRAMES,
  NEEDLE_LOOK_TICKS,
  SQUASH_HOLD_TICKS,
  armPath,
  incomingAt,
  liftFrames,
  sequenceFor,
  settleFrames,
  swingFrames,
  transitionFor,
  type MotionStep,
  type Squash,
  type Transition,
} from "./transitions";

const idle = snapshot({ phase: "idle", album_id: null, side: null, track: null });
const cued = snapshot({ phase: "cued", track: null, track_ms: null, side_ms: null });
const playing = snapshot({ phase: "playing" });
const needleUp = snapshot({ phase: "needle_up" });
const runout = snapshot({ phase: "runout" });

/** The crate cover rect at 3x in the pixel face (5.69c): where the cover of a load starts and an eject's ends. */
const ORIGIN: Rect = { x: 45, y: 79, w: 110, h: 110 };

/** The lever up and the light on, the arm seated: the look of a swing and of the first tick of a lift. */
const lifted = (pose: number): ArmTuple => ({ pose, lifted: false, lever: "up", light: "on" });
/** The needle up with the lifted look (R2-D12): the lever up and the light on, the headshell end 1 px up. */
const raised = (pose: number): ArmTuple => ({ ...lifted(pose), lifted: true });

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
  it("the drop of a seated arm (after a swing) holds the pose lever up for two frames and puts the lever down on the last one", () => {
    expect(settleFrames(16)).toEqual([lifted(16), lifted(16), { pose: 16, lifted: false, lever: "down", light: "off" }]);
    expect(settleFrames(16, false)).toEqual(settleFrames(16));
  });

  it("the drop of a lifted arm settles the look one tick after the Drop and puts the lever down on the last frame, on the same pose", () => {
    const frames = settleFrames(16, true);
    expect(frames).toEqual([raised(16), lifted(16), { pose: 16, lifted: false, lever: "down", light: "off" }]);
    expect(frames.map((frame) => frame.lifted).indexOf(false)).toBe(NEEDLE_LOOK_TICKS);
    expect(frames.every((frame) => frame.pose === 16)).toBe(true);
  });

  it("the settle comes no later than the step where the lever goes down, and never before the measured tick", () => {
    for (const pose of [0, 16, 32]) {
      const frames = settleFrames(pose, true);
      const [off, down] = [frames.findIndex((frame) => !frame.lifted), frames.findIndex((frame) => frame.lever === "down")];
      expect(off).toBeGreaterThanOrEqual(NEEDLE_LOOK_TICKS);
      expect(off).toBeLessThanOrEqual(down);
    }
  });

  it("the lift raises the lever and lights the lamp on its first frame, the look one tick later, then holds the pose", () => {
    expect(liftFrames(16)).toEqual([lifted(16), raised(16), raised(16)]);
    expect(liftFrames(16).findIndex((frame) => frame.lifted)).toBe(NEEDLE_LOOK_TICKS);
  });

  it("the look rises during the platter's spin-down, not after it: well inside the 0.9 s", () => {
    const rise = liftFrames(16).findIndex((frame) => frame.lifted) * FRAME_MS;
    expect(rise).toBeGreaterThanOrEqual(FRAME_MS);
    expect(rise).toBeLessThan(SPIN_DOWN_S * 1000);
  });

  it("has no look in a lift that is not asked to rise, and none at a pose with no lifted frame", () => {
    expect(liftFrames(16, false)).toEqual([lifted(16), lifted(16), lifted(16)]);
    for (const pose of [RUNOUT_POSE, REST_POSE, 35, 36, 37]) {
      expect(liftFrames(pose, true), `lift at ${pose}`).toEqual([lifted(pose), lifted(pose), lifted(pose)]);
      expect(settleFrames(pose, true).every((frame) => !frame.lifted), `settle at ${pose}`).toBe(true);
    }
  });
});

describe("armPath", () => {
  it("drop: swing to the groove lifted, then three settling frames (at most 11)", () => {
    const path = armPath(armTuple("cued", null), armTuple("playing", 0.5));
    expect(path.length).toBeLessThanOrEqual(MAX_SWING_FRAMES + 3);
    expect(path.slice(-3)).toEqual(settleFrames(16, false));
    const swing = path.slice(0, -3);
    expect(swing.length).toBeGreaterThan(0);
    expect(swing.every((frame) => frame.lever === "up" && frame.light === "on")).toBe(true);
  });

  it("drop without a swing when the arm is already over the groove", () => {
    expect(armPath(armTuple("needle_up", 0.5), armTuple("playing", 0.5))).toEqual(settleFrames(16, true));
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

  it("a lifted arm that has to travel settles to its seated frame first, on the same pose, and then swings seated", () => {
    for (const to of [armTuple("cued", null), armTuple("runout", 1)]) {
      const path = armPath(armTuple("needle_up", 0.5), to);
      expect(path[0]).toEqual(lifted(16));
      const firstSwing = path.findIndex((frame) => frame.pose !== 16);
      expect(firstSwing).toBeGreaterThan(0);
      expect(path.every((frame) => !frame.lifted)).toBe(true);
    }
  });

  it("the stylus pose is the same on every frame of a lift and of a drop", () => {
    expect(new Set(armPath(armTuple("playing", 0.5), armTuple("needle_up", 0.5)).map((frame) => frame.pose))).toEqual(new Set([16]));
    expect(new Set(armPath(armTuple("needle_up", 0.5), armTuple("playing", 0.5)).map((frame) => frame.pose))).toEqual(new Set([16]));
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
    expect(sequenceFor("drop", rest, to).at(-1)).toEqual({ arm: to, away: false, shelf: 0, squash: null, trip: null });
  });

  it("a load keeps the record out while its trip runs, with the arm parked, and seats it on the resting frame", () => {
    const steps = sequenceFor("load", rest, rest, false, ORIGIN);
    expect(steps.length).toBeGreaterThan(1);
    expect(steps[0]!.away).toBe(true);
    expect(steps.at(-1)!.away).toBe(false);
    expect(steps.every((step) => step.arm.pose === REST_POSE)).toBe(true);
  });

  it("eject lifts the arm clear, then runs the trip out", () => {
    const steps = sequenceFor("eject", armTuple("playing", 0.5), rest, false, ORIGIN);
    expect(steps.at(-1)).toEqual({ arm: rest, away: true, shelf: 16, squash: null, trip: null });
    const firstTrip = steps.findIndex((step) => step.trip !== null);
    expect(firstTrip).toBeGreaterThan(0);
    expect(steps[firstTrip - 1]!.arm).toEqual(rest);
  });

  it.each([
    ["playing", armTuple("playing", 0.5)],
    ["needle up", armTuple("needle_up", 0.5)],
    ["runout", armTuple("runout", 1)],
    ["cued", armTuple("cued", null)],
  ])("the flip does not start while the arm is over the record (from %s)", (_, from) => {
    for (const to of [rest, armTuple("playing", 0)]) {
      const steps = sequenceFor("flip", from, to);
      for (const step of steps.filter((candidate) => candidate.squash !== null)) {
        expect(step.arm).toEqual(rest);
        expect(step.away).toBe(false);
      }
    }
  });

  it("a change to another disc runs the disc change, lift to landing, with no squash", () => {
    const steps = sequenceFor("changeDisc", armTuple("playing", 0.5), armTuple("playing", 0));
    const trips = steps.flatMap((step) => (step.trip === null ? [] : [step.trip]));
    expect(trips).toEqual(changeDiscTrip());
    expect(steps.every((step) => step.squash === null)).toBe(true);
    expect(steps.at(-1)).toEqual({ arm: armTuple("playing", 0), away: false, shelf: 0, squash: null, trip: null });
  });

  it("tells the step the incoming side shows from: the first step after the edge, the first tick of the arriving disc (R3-1)", () => {
    const flip = sequenceFor("flip", armTuple("runout", 1), rest);
    const firstAfter = flip.findIndex((step) => step.squash?.half === "after");
    expect(incomingAt("flip", flip)).toBe(firstAfter);
    expect(firstAfter).toBeGreaterThan(0);
    expect(flip[firstAfter - 1]!.squash?.width).toBe("edge");

    const disc = sequenceFor("changeDisc", armTuple("runout", 1), rest);
    const at = incomingAt("changeDisc", disc);
    // The leaving disc is into the sleeve on the tick before; the arriving disc starts its way out on the tick at `at`.
    expect(disc[at]!.trip?.disc).toMatchObject({ size: 82, shadow: 0, above: false });
    expect(disc[at - 1]!.trip?.disc).toMatchObject({ size: 82, shadow: 0, above: false });
    expect(disc[at + 1]!.trip?.disc?.box.x).toBeLessThan(disc[at]!.trip!.disc!.box.x);
    expect(disc[at - 2]!.trip?.disc?.box.x).toBeLessThan(disc[at - 1]!.trip!.disc!.box.x);

    expect(incomingAt("load", sequenceFor("load", rest, rest, false, ORIGIN))).toBe(0);
    expect(incomingAt("eject", sequenceFor("eject", rest, rest, false, ORIGIN))).toBe(0);
  });

  it("gives the final step at once with reduced motion", () => {
    const to = armTuple("playing", 0.5);
    expect(sequenceFor("drop", rest, to, true)).toEqual([{ arm: to, away: false, shelf: 0, squash: null, trip: null }]);
    expect(sequenceFor("eject", to, rest, true, ORIGIN)).toEqual([{ arm: rest, away: true, shelf: 16, squash: null, trip: null }]);
    expect(sequenceFor("flip", armTuple("runout", 1), rest, true)).toEqual([
      { arm: rest, away: false, shelf: 0, squash: null, trip: null },
    ]);
    expect(sequenceFor("changeDisc", armTuple("runout", 1), rest, true)).toEqual([
      { arm: rest, away: false, shelf: 0, squash: null, trip: null },
    ]);
  });

  it("always has at least one step", () => {
    expect(sequenceFor("swing", rest, rest)).toEqual([{ arm: rest, away: false, shelf: 0, squash: null, trip: null }]);
  });
});

describe("the load, eject and disc-change trips (R2-D2, R2-D3, 5.69h)", () => {
  const rest = armTuple("cued", null);
  const tuples = [armTuple("playing", 0.5), armTuple("needle_up", 0.5), armTuple("runout", 1), rest, armTuple("idle", null)];
  const trips = (steps: readonly MotionStep[]): Trip[] => steps.flatMap((step) => (step.trip === null ? [] : [step.trip]));
  const same = (a: Rect | null, b: Rect) => a !== null && a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h;
  /** Where each part of a load starts, in trip ticks (R2-D2: dim in, cover, hold, out, grow, landing, dim out). */
  const AT = {
    cover: DIM_TICKS,
    hold: DIM_TICKS + COVER_TICKS,
    out: DIM_TICKS + COVER_TICKS + HOLD_TICKS,
    grow: DIM_TICKS + COVER_TICKS + HOLD_TICKS + OUT_TICKS,
    land: DIM_TICKS + COVER_TICKS + HOLD_TICKS + OUT_TICKS + GROW_TICKS,
    dimOut: DIM_TICKS + COVER_TICKS + HOLD_TICKS + OUT_TICKS + GROW_TICKS + LAND_TICKS,
  };

  it("a load runs dim in, cover, hold, out, grow, landing and dim out in that order, 47 ticks, then the resting frame", () => {
    const steps = sequenceFor("load", rest, rest, false, ORIGIN);
    const run = trips(steps);

    expect(LOAD_TICKS).toBe(47);
    expect(steps).toHaveLength(LOAD_TICKS + 1);
    expect(run).toEqual(loadTrip(ORIGIN));
    expect(run.slice(0, AT.cover).map((tick) => [tick.dim, tick.shelf, same(tick.cover, ORIGIN), tick.disc])).toEqual([
      [1, 13, true, null],
      [3, 11, true, null],
      [4, 8, true, null],
      [5, 5, true, null],
      [7, 3, true, null],
      [8, 0, true, null],
    ]);
    const cover = run.slice(AT.cover, AT.hold);
    expect(cover.map((tick) => tick.dim)).toEqual(Array(COVER_TICKS).fill(8));
    expect(cover.every((tick) => tick.disc === null && tick.cover !== null && !same(tick.cover, ORIGIN))).toBe(true);
    expect(same(cover.at(-1)!.cover, bayCover)).toBe(true);
    expect(run.slice(AT.hold, AT.out).every((tick) => same(tick.cover, bayCover) && tick.disc === null && tick.dim === 8)).toBe(true);
    expect(run.slice(AT.out, AT.grow).map((tick) => [tick.disc?.size, tick.disc?.above, tick.disc?.shadow])).toEqual(
      Array(OUT_TICKS).fill([82, false, 0]),
    );
    expect(run.slice(AT.grow, AT.land).map((tick) => [tick.disc?.size, tick.disc?.above, tick.disc?.shadow])).toEqual(
      [82, 84, 87, 91, 95, 99, 104, 108, 112, 116, 120, 123, 125, 125].map((size) => [size, true, 1]),
    );
    expect(run.slice(AT.land, AT.dimOut).map((tick) => [tick.disc?.size, tick.disc?.shadow])).toEqual([[125, 1], [125, 0]]);
    // The six dim-out ticks: the record on its seat and the bay's own cover, a bare box (R5-8), both drawn by the trip above the dither.
    expect(run.slice(AT.dimOut).map((tick) => [tick.dim, tick.cover, tick.disc?.size, tick.disc?.shadow, tick.away])).toEqual(
      [7, 5, 4, 3, 1, 0].map((dim) => [dim, { ...bayCover }, 125, 0, false]),
    );
    expect(steps.at(-1)).toEqual({ arm: rest, away: false, shelf: 0, squash: null, trip: null });
  });

  it("the hold is at least HOLD_TICKS ticks: the cover waits on the bay after it has arrived, with nothing else moving", () => {
    expect(HOLD_TICKS).toBeGreaterThanOrEqual(3);
    const run = trips(sequenceFor("load", rest, rest, false, ORIGIN));
    const arrived = run.findIndex((tick, index) => index >= AT.cover && same(tick.cover, bayCover));
    let waiting = 0;
    while (run[arrived + 1 + waiting]?.disc === null && same(run[arrived + 1 + waiting]!.cover, bayCover)) waiting += 1;
    expect(arrived).toBe(AT.hold - 1);
    expect(waiting).toBeGreaterThanOrEqual(HOLD_TICKS);
  });

  it("an eject runs the arm to rest first and then the load in exact reverse, tick for tick", () => {
    const from = armTuple("playing", 0.5);
    const steps = sequenceFor("eject", from, rest, false, ORIGIN);
    const first = steps.findIndex((step) => step.trip !== null);
    const load = loadTrip(ORIGIN);
    const run = trips(steps);

    expect(first).toBe(armPath(from, rest).length);
    expect(first).toBeGreaterThan(0);
    expect(steps.slice(0, first).map((step) => step.arm)).toEqual(armPath(from, rest));
    expect(steps.slice(0, first).every((step) => step.trip === null && !step.away)).toBe(true);
    expect(run).toEqual(ejectTrip(ORIGIN));
    expect(run).toHaveLength(LOAD_TICKS);
    run.forEach((tick, k) => expect(tick, `eject tick ${k} is load tick ${LOAD_TICKS - 1 - k}`).toEqual(load[LOAD_TICKS - 1 - k]));
    // dim in, lift, shrink, into the sleeve, hold, cover up, dim out
    expect(run.slice(0, DIM_TICKS).map((tick) => [tick.dim, tick.disc?.size, tick.disc?.shadow])).toEqual(
      [0, 1, 3, 4, 5, 7].map((dim) => [dim, 125, 0]),
    );
    expect(run[DIM_TICKS]!.disc).toMatchObject({ size: 125, shadow: 0 });
    expect(run.at(-1)!.cover).toMatchObject(ORIGIN);
    expect(steps.at(-1)).toEqual({ arm: rest, away: true, shelf: 16, squash: null, trip: null });
    expect(steps).toHaveLength(first + LOAD_TICKS + 1);
  });

  it("no trip tick of a load, an eject or a disc change says anything of the rings: they travel with the disc (R3-1)", () => {
    for (const kind of ["load", "eject", "changeDisc"] as const) {
      for (const tick of trips(sequenceFor(kind, armTuple("playing", 0.5), rest, false, ORIGIN))) expect(tick, kind).not.toHaveProperty("rings");
    }
  });

  it("a disc change runs the arm back, 60 trip ticks and the arm onward, lined for as long as the disc is away and the cover on bayCover throughout", () => {
    const [from, to] = [armTuple("playing", 0.5), armTuple("playing", 0)];
    const steps = sequenceFor("changeDisc", from, to);
    const first = steps.findIndex((step) => step.trip !== null);
    const last = steps.length - 1 - [...steps].reverse().findIndex((step) => step.trip !== null);
    const run = steps.slice(first, last + 1);

    expect(CHANGE_DISC_TICKS).toBe(60);
    expect(steps.slice(0, first).map((step) => step.arm)).toEqual(armPath(from, rest));
    expect(first).toBeGreaterThan(0);
    expect(run).toHaveLength(CHANGE_DISC_TICKS);
    expect(trips(run)).toEqual(changeDiscTrip());
    expect(run.every((step) => step.trip !== null && (!step.trip.away || step.trip.dim === 8) && same(step.trip.cover, bayCover))).toBe(true);
    expect(steps.slice(last + 1).map((step) => step.arm)).toEqual(armPath(rest, to));
    expect(steps.slice(last + 1).length).toBeGreaterThan(1);
    expect(steps.slice(0, first).concat(steps.slice(last + 1)).every((step) => step.trip === null && !step.away)).toBe(true);
    expect(steps.at(-1)).toEqual({ arm: to, away: false, shelf: 0, squash: null, trip: null });
  });

  it("a disc change onto the rest arm ends with the resting frame after the last trip tick", () => {
    const steps = sequenceFor("changeDisc", armTuple("runout", 1), rest);
    expect(trips(steps)).toEqual(changeDiscTrip());
    expect(steps.at(-2)!.trip).toEqual(changeDiscTrip().at(-1));
    expect(steps.at(-1)).toEqual({ arm: rest, away: false, shelf: 0, squash: null, trip: null });
  });

  it("(R3-1) a disc change keeps the side that leaves drawn until the leaving disc is in the sleeve and shows the new side's from the arriving disc's first tick: incoming index 30 of 60", () => {
    const steps = sequenceFor("changeDisc", armTuple("playing", 0.5), armTuple("playing", 0));
    const at = incomingAt("changeDisc", steps);
    const lift = steps.findIndex((step) => step.trip !== null);

    // The side that leaves is drawn on the arm-back steps and on the 30 ticks of the dim in, the lift, shrink and way into
    // the sleeve; the new side takes over on the first tick of the arriving disc's way out (trip tick 31 of 60).
    expect(CHANGE_DISC_TICKS).toBe(60);
    expect(at).toBe(lift + CHANGE_DISC_TICKS / 2);
    expect(at - lift).toBe(30);
    expect(steps[at - 1]!.trip!.disc).toMatchObject({ size: 82, above: false });
    expect(steps[at]!.trip!.disc).toMatchObject({ size: 82, above: false });
    // The leaving disc's last tick is the same box as the arriving disc's first: the turn at the sleeve.
    expect(steps[at - 1]!.trip!.disc!.box).toEqual(steps[at]!.trip!.disc!.box);
    expect(steps.slice(lift + DIM_TICKS, at + LAND_TICKS).every((step) => step.trip !== null && step.trip.away)).toBe(true);
    expect(incomingAt("load", sequenceFor("load", rest, rest, false, ORIGIN))).toBe(0);
  });

  it("a load marks its last hold tick as the one where it waits for the data, and no other step of any sequence waits", () => {
    for (const from of [rest, armTuple("playing", 0.5)]) {
      const steps = sequenceFor("load", from, rest, false, ORIGIN);
      const waits = steps.flatMap((step, index) => (step.wait === true ? [index] : []));
      const first = steps.findIndex((step) => step.trip !== null);
      expect(waits).toEqual([first + AT.out - 1]);
      expect(steps[waits[0]!]!.trip).toEqual(loadTrip(ORIGIN)[AT.out - 1]);
      expect(steps[waits[0]!]!.trip).toMatchObject({ dim: 8, disc: null });
      expect(steps[waits[0]! + 1]!.trip!.disc).toMatchObject({ size: 82 });
    }
    for (const kind of ["eject", "changeDisc", "flip", "drop", "lift", "swing"] as const) {
      for (const step of sequenceFor(kind, armTuple("playing", 0.5), rest, false, ORIGIN)) expect(step.wait ?? false, kind).toBe(false);
    }
    expect(sequenceFor("load", rest, rest, true, ORIGIN).every((step) => step.wait !== true)).toBe(true);
  });

  it("the arm tuple is the rest tuple on every trip tick: pose and lever do not change", () => {
    for (const kind of ["load", "eject", "changeDisc"] as const) {
      for (const from of tuples) {
        for (const to of tuples) {
          const run = sequenceFor(kind, from, to, false, ORIGIN).filter((step) => step.trip !== null);
          expect(run.length, `${kind} has a trip`).toBeGreaterThanOrEqual(LOAD_TICKS);
          for (const step of run) expect(step.arm).toEqual(rest);
        }
      }
    }
  });

  it("the arm goes back to rest before a load that follows another record, with the platter empty, and onward after it", () => {
    const [from, to] = [armTuple("playing", 0.5), armTuple("playing", 0)];
    const steps = sequenceFor("load", from, to, false, ORIGIN);
    const first = steps.findIndex((step) => step.trip !== null);
    const last = steps.length - 1 - [...steps].reverse().findIndex((step) => step.trip !== null);

    expect(steps.slice(0, first).map((step) => step.arm)).toEqual(armPath(from, rest));
    expect(steps.slice(0, first).every((step) => step.away && step.trip === null)).toBe(true);
    expect(steps.slice(last + 1).map((step) => step.arm)).toEqual(armPath(rest, to));
    expect(steps.at(-1)).toEqual({ arm: to, away: false, shelf: 0, squash: null, trip: null });
  });

  it("the last step is the resting frame of the new state: trip null, the dither 0", () => {
    for (const kind of ["load", "eject", "changeDisc"] as const) {
      for (const from of tuples) {
        for (const to of tuples) {
          const steps = sequenceFor(kind, from, to, false, ORIGIN);
          expect(steps.at(-1), `${kind}`).toEqual({ arm: to, away: kind === "eject", shelf: kind === "eject" ? 16 : 0, squash: null, trip: null });
          // A trip tick is never replaced by it: the last tick of the trip is still there.
          expect(trips(steps).length).toBeGreaterThanOrEqual(LOAD_TICKS);
        }
      }
    }
  });

  it("the record is off the platter exactly while the trip's disc is away: away is true on those ticks and false on every other step but the eject's last", () => {
    for (const kind of ["load", "eject", "changeDisc"] as const) {
      for (const to of tuples) {
        const steps = sequenceFor(kind, armTuple("playing", 0.5), to, false, ORIGIN);
        for (const step of steps.slice(0, -1)) {
          const away = step.trip === null ? kind === "load" && step.away : step.trip.away;
          expect(step.away, `${kind}`).toBe(away);
        }
        expect(trips(steps).some((tick) => tick.away)).toBe(true);
        // The record is seated for the dim ticks: once in a load and an eject, at both ends of a disc change.
        expect(trips(steps).filter((tick) => !tick.away)).toHaveLength(kind === "changeDisc" ? 2 * DIM_TICKS : DIM_TICKS);
      }
    }
  });

  it("reduced motion is the final frame alone: no dim, no cover, no disc", () => {
    for (const kind of ["load", "eject", "changeDisc"] as const) {
      for (const to of tuples) {
        expect(sequenceFor(kind, armTuple("playing", 0.5), to, true, ORIGIN)).toEqual([
          { arm: to, away: kind === "eject", shelf: kind === "eject" ? 16 : 0, squash: null, trip: null },
        ]);
      }
    }
  });

  // Pin, green from the start: a flip squashes and never runs a trip, and it is the 15 ticks of nine looks it was.
  it("only a load, an eject and a disc change carry a trip; a flip carries a squash and never a trip", () => {
    for (const kind of ["drop", "lift", "flip", "swing"] as const) {
      for (const from of tuples) {
        for (const to of tuples) {
          for (const step of sequenceFor(kind, from, to, false, ORIGIN)) expect(step.trip ?? null, `${kind}`).toBeNull();
        }
      }
    }
    for (const kind of ["load", "eject", "changeDisc"] as const) {
      expect(trips(sequenceFor(kind, rest, rest, false, ORIGIN)).length, `${kind}`).toBeGreaterThan(0);
      for (const step of sequenceFor(kind, rest, rest, false, ORIGIN)) expect(step.squash).toBeNull();
    }
  });

  // Pin, green from the start.
  it("the flip is unchanged: 15 ticks, nine looks", () => {
    const squashed = sequenceFor("flip", armTuple("runout", 1), armTuple("playing", 0)).filter((step) => step.squash !== null);
    expect(squashed).toHaveLength(15);
    expect(new Set(squashed.map((step) => `${step.squash!.width}/${step.squash!.half}/${step.squash!.lift}`)).size).toBe(9);
  });
});

describe("the flip of a same-disc side change (R2-D8, 58-flip.gif)", () => {
  const rest = armTuple("cued", null);
  const [from, onward] = [armTuple("runout", 1), armTuple("playing", 0)];
  const squashes = (steps: readonly MotionStep[]): Squash[] => steps.flatMap((step) => (step.squash === null ? [] : [step.squash]));
  const label = ({ width, half, lift }: Squash) => `${width}/${half}/${lift}`;
  /** The squash steps run by run: how many ticks each look is held. */
  const runs = (steps: readonly MotionStep[]) => {
    const out: { squash: Squash; ticks: number }[] = [];
    for (const squash of squashes(steps)) {
      const last = out.at(-1);
      if (last !== undefined && label(last.squash) === label(squash)) last.ticks += 1;
      else out.push({ squash, ticks: 1 });
    }
    return out;
  };
  /** The prototype's flip: lift 1, lift 2, 70, 35, edge, 35, 70, 100 lifted 2, lift 1, in ticks of 83 ms (5.68k). */
  const MEASURED = [
    ["100/before/1", 1],
    ["100/before/2", 1],
    ["70/before/2", 2],
    ["35/before/2", 2],
    ["edge/before/2", 2],
    ["35/after/2", 2],
    ["70/after/2", 2],
    ["100/after/2", 2],
    ["100/after/1", 1],
  ] as const;
  const MEASURED_TICKS = 15;

  it("a side change on the same disc runs arm back, raise, squash, edge, widen, lower and arm onward in that order", () => {
    const steps = sequenceFor("flip", from, onward);
    const squashed = steps.flatMap((step, index) => (step.squash === null ? [] : [index]));

    expect(runs(steps).map((run) => label(run.squash))).toEqual(MEASURED.map(([name]) => name));
    expect(squashed).toEqual(squashed.map((_, offset) => squashed[0]! + offset));
    // The arm goes back to rest before the first squash step and goes onward after the last.
    const armBack = steps.slice(0, squashed[0]!);
    expect(armBack.length).toBeGreaterThan(0);
    expect(armBack.every((step) => step.squash === null && !step.away)).toBe(true);
    expect(armBack.at(-1)!.arm.pose).not.toBe(onward.pose);
    const armOnward = steps.slice(squashed.at(-1)! + 1);
    expect(armOnward.length).toBeGreaterThan(1);
    expect(armOnward.every((step) => step.squash === null && !step.away)).toBe(true);
    expect(armOnward.at(0)!.arm.pose).toBe(REST_POSE);
    expect(steps.at(-1)).toEqual({ arm: onward, away: false, shelf: 0, squash: null, trip: null });
  });

  it("the widths go 100, 70, 35, edge, 35, 70, 100 (seven widths, in that order) and each squash step is held for at least the measured ticks (2)", () => {
    const steps = sequenceFor("flip", from, rest);
    const widths = squashes(steps).map((squash) => squash.width);
    expect(widths.filter((width, index) => width !== widths[index - 1])).toEqual([100, 70, 35, "edge", 35, 70, 100]);
    // The two squashed widths are the ones the `flip`, `rings-squash` and `label-ring` sheets share.
    expect(SQUASH_WIDTHS.map(({ factor }: { factor: number }) => Math.round(factor * 100))).toEqual([70, 35]);

    expect(SQUASH_HOLD_TICKS).toBeGreaterThanOrEqual(2);
    for (const { squash, ticks } of runs(steps)) {
      if (squash.width !== 100 || (squash.half === "after" && squash.lift === 2)) {
        expect(ticks).toBeGreaterThanOrEqual(SQUASH_HOLD_TICKS);
      }
    }
  });

  it("the raise opens 0 to 2 and the lowering closes 2 to 0, each in at least two steps", () => {
    const steps = sequenceFor("flip", from, rest);
    const lifts = squashes(steps).map((squash) => squash.lift);
    const raise = lifts.slice(0, lifts.indexOf(2) + 1);
    const lowering = lifts.slice(lifts.lastIndexOf(2));

    expect(LIFT_TICKS).toBeGreaterThanOrEqual(1);
    expect(DROP_TICKS).toBeGreaterThanOrEqual(1);
    expect(raise.length).toBeGreaterThanOrEqual(2);
    expect(raise[0]).toBe(1);
    expect(raise.every((lift, index) => index === 0 || lift >= raise[index - 1]!)).toBe(true);
    expect(lowering.length).toBeGreaterThanOrEqual(2);
    expect(lowering.at(-1)).toBe(1);
    expect(lowering.every((lift, index) => index === 0 || lift <= lowering[index - 1]!)).toBe(true);
    // Never above 2 px, the squashed bodies and the edge are all at 2, and the resting frame is seated.
    expect(Math.max(...lifts)).toBe(2);
    expect(squashes(steps).filter((squash) => squash.width !== 100).every((squash) => squash.lift === 2)).toBe(true);
    expect(steps.at(-1)!.squash).toBeNull();
  });

  it("the steps before the edge are half before and the ones after are half after, so the first half shows the rings of seen.before", () => {
    const steps = sequenceFor("flip", from, rest);
    const squashed = steps.filter((step) => step.squash !== null);
    const lastEdge = squashed.map((step) => step.squash!.width).lastIndexOf("edge");
    const firstEdge = squashed.findIndex((step) => step.squash!.width === "edge");

    expect(firstEdge).toBeGreaterThan(0);
    expect(lastEdge).toBeLessThan(squashed.length - 1);
    // The edge is the last step of the old side: it draws no rings and the new side's wait for the step after it.
    expect(squashed.slice(0, lastEdge + 1).every((step) => step.squash!.half === "before")).toBe(true);
    expect(squashed.slice(lastEdge + 1).every((step) => step.squash!.half === "after")).toBe(true);
    expect(squashed.slice(lastEdge + 1).every((step) => step.squash!.width !== "edge")).toBe(true);
  });

  it("the new side shows from the first step after the edge: incomingAt is the first half-after step", () => {
    for (const to of [rest, onward]) {
      const steps = sequenceFor("flip", from, to);
      const incoming = incomingAt("flip", steps);
      expect(incoming).toBe(steps.findIndex((step) => step.squash?.half === "after"));
      expect(steps.slice(0, incoming).every((step) => step.squash?.half !== "after")).toBe(true);
      expect(steps.slice(incoming).filter((step) => step.squash !== null).every((step) => step.squash!.half === "after")).toBe(true);
    }
  });

  it("the flip lasts at least the measured total, about 1.3 s, plus the arm: no step is shorter than the measured one, so the whole is never shorter", () => {
    const [bare, withArm] = [sequenceFor("flip", rest, rest), sequenceFor("flip", from, onward)];
    for (const steps of [bare, withArm]) {
      const found = runs(steps);
      expect(found.length).toBe(MEASURED.length);
      found.forEach((run, index) => expect(run.ticks).toBeGreaterThanOrEqual(MEASURED[index]![1]));
      expect(squashes(steps).length).toBeGreaterThanOrEqual(MEASURED_TICKS);
      expect(squashes(steps).length * FRAME_MS).toBeGreaterThanOrEqual(MEASURED_TICKS * (1000 / 12) - 1e-6);
    }
    expect(withArm.length).toBeGreaterThan(bare.length);
  });

  it("the arm tuple is the rest tuple on every step between the arm back and the arm onward: pose and lever do not change during the flip", () => {
    for (const start of [from, armTuple("playing", 0.5), armTuple("needle_up", 0.5), rest]) {
      for (const to of [rest, onward]) {
        const steps = sequenceFor("flip", start, to);
        const squashed = steps.filter((step) => step.squash !== null);
        expect(squashed.length).toBeGreaterThan(0);
        for (const step of squashed) expect(step.arm).toEqual(rest);
        expect(new Set(squashed.map((step) => `${step.arm.pose}/${step.arm.lever}/${step.arm.light}/${step.arm.lifted}`)).size).toBe(1);
      }
    }
  });

  it("a flip has no slide and no step of the old flip sheet: a step is the arm, whether the disc is away, the shelf, the squash and a trip it never has", () => {
    for (const steps of [sequenceFor("flip", from, rest), sequenceFor("flip", from, onward)]) {
      expect(steps.every((step) => !step.away && Object.keys(step).sort().join() === "arm,away,shelf,squash,trip")).toBe(true);
    }
  });

  it("the last step is the resting frame of the new state", () => {
    for (const to of [rest, onward]) {
      const steps = sequenceFor("flip", from, to);
      expect(steps.at(-1)).toEqual({ arm: to, away: false, shelf: 0, squash: null, trip: null });
      expect(steps.at(-1)!.squash).toBeNull();
      expect(steps.filter((step) => step.squash !== null).length).toBeGreaterThan(0);
    }
  });

  it("reduced motion is the final frame alone, with no squash and no lift", () => {
    for (const to of [rest, onward]) {
      expect(sequenceFor("flip", from, to, true)).toEqual([{ arm: to, away: false, shelf: 0, squash: null, trip: null }]);
    }
  });

  it("only a flip squashes the record: no other sequence carries a squash step", () => {
    const tuples = [armTuple("playing", 0.5), armTuple("needle_up", 0.5), armTuple("runout", 1), armTuple("cued", null), armTuple("idle", null)];
    const kinds: Transition[] = ["load", "eject", "drop", "lift", "changeDisc", "swing"];
    for (const kind of kinds) {
      for (const start of tuples) {
        for (const to of tuples) {
          for (const reduced of [false, true]) {
            for (const step of sequenceFor(kind, start, to, reduced)) expect(step.squash).toBeNull();
          }
        }
      }
    }
  });
});

describe("the needle-up look in the sequences (R2-D12, A3 of 70-needle-arm.gif)", () => {
  const [playing, up] = [armTuple("playing", 0.5), armTuple("needle_up", 0.5)];
  const looks = (steps: { arm: ArmTuple }[]) => steps.map((step) => step.arm.lifted);

  it("Lift: the look shows one tick after the Lift, during the spin-down, and stays up to the end", () => {
    const steps = sequenceFor("lift", playing, up);
    expect(looks(steps)).toEqual([false, true, true]);
    expect(steps.findIndex((step) => step.arm.lifted)).toBeGreaterThanOrEqual(NEEDLE_LOOK_TICKS);
    expect(steps.findIndex((step) => step.arm.lifted) * FRAME_MS).toBeLessThan(SPIN_DOWN_S * 1000);
    expect(steps.at(-1)!.arm).toEqual(up);
    expect(steps.every((step) => step.arm.lever === "up" && step.arm.light === "on")).toBe(true);
  });

  it("Drop: the look settles one tick after the Drop and no later than the step where the lever goes down", () => {
    const steps = sequenceFor("drop", up, playing);
    expect(looks(steps)).toEqual([true, false, false]);
    expect(steps.findIndex((step) => !step.arm.lifted)).toBeGreaterThanOrEqual(NEEDLE_LOOK_TICKS);
    expect(steps.findIndex((step) => !step.arm.lifted)).toBeLessThanOrEqual(steps.findIndex((step) => step.arm.lever === "down"));
    expect(steps.at(-1)!.arm).toEqual(playing);
  });

  it("the stylus pose is the same on every step of a Lift and of a Drop, and of the needle-up state itself", () => {
    for (const steps of [sequenceFor("lift", playing, up), sequenceFor("drop", up, playing)]) {
      expect(steps.every((step) => step.arm.pose === 16)).toBe(true);
    }
    for (const progress of [0, 0.5, 1]) {
      expect(armTuple("needle_up", progress).pose).toBe(armTuple("playing", progress).pose);
    }
  });

  it("each step of the rise and of the settle lasts a whole tick of 12 a second, as a step of the prototype does", () => {
    // The sequence is played by the tick: a step is shown for FRAME_MS, so no step is shorter than the prototype's 83 ms.
    expect(FRAME_MS).toBeGreaterThanOrEqual(1000 / 12 - 1e-9);
    expect(NEEDLE_LOOK_TICKS).toBe(1);
  });

  it("the lever and the light do as before: up and on from the first step of a Lift, the light following the lever on every step", () => {
    const paths = [
      sequenceFor("lift", playing, up),
      sequenceFor("drop", up, playing),
      sequenceFor("swing", up, armTuple("cued", null)),
      sequenceFor("eject", up, armTuple("idle", null)),
    ];
    for (const steps of paths) {
      steps.forEach((step) => expect(step.arm.light === "on").toBe(step.arm.lever === "up"));
    }
    expect(sequenceFor("drop", up, playing).map((step) => step.arm.lever)).toEqual(["up", "up", "down"]);
  });

  it.each<[Transition, ArmTuple, ArmTuple]>([
    ["swing", up, armTuple("cued", null)],
    ["eject", up, armTuple("idle", null)],
    ["flip", up, armTuple("cued", null)],
    ["changeDisc", up, armTuple("cued", null)],
    ["flip", up, armTuple("playing", 0)],
  ])("%s from a lifted arm settles it to its seated frame before the first swing pose, and swings seated", (kind, from, to) => {
    const steps = sequenceFor(kind, from, to);
    const first = steps.findIndex((step) => step.arm.pose !== from.pose);
    expect(first).toBeGreaterThan(0);
    // Seated on the same pose before the swing starts, and no lifted frame after it.
    expect(steps[first - 1]!.arm).toEqual(lifted(from.pose));
    expect(steps.slice(first).every((step) => !step.arm.lifted)).toBe(true);
    // The look goes off once and never comes back.
    const states = looks(steps);
    expect(states.indexOf(false)).toBeGreaterThan(-1);
    expect(states.slice(states.indexOf(false)).every((on) => !on)).toBe(true);
  });

  it("no lifted look in runout, cued, idle, at the rest pose or on a swing pose, in any sequence", () => {
    const tuples = [armTuple("playing", 0.5), up, armTuple("runout", 1), armTuple("cued", null), armTuple("idle", null)];
    const kinds: Transition[] = ["load", "eject", "drop", "lift", "flip", "changeDisc", "swing"];
    for (const kind of kinds) {
      for (const from of tuples) {
        for (const to of tuples) {
          for (const step of sequenceFor(kind, from, to)) {
            if (step.arm.lifted) {
              expect([kind, step.arm.pose < GROOVE_POSES, step.arm.lever]).toEqual([kind, true, "up"]);
              expect(step.arm.pose).toBeLessThan(POSE_COUNT);
            }
          }
        }
      }
    }
    for (const trip of [[REST_POSE, 0], [16, REST_POSE], [RUNOUT_POSE, REST_POSE]] as const) {
      expect(swingFrames(trip[0], trip[1]).every((frame) => !frame.lifted)).toBe(true);
    }
  });

  it("the float and the lift never stack: every lifted step has the needle-up ground shadow, never the float's frame", () => {
    for (const steps of [sequenceFor("lift", playing, up), sequenceFor("drop", up, playing)]) {
      for (const { arm } of steps) {
        expect(shadowFrame(arm, true)).toBe(shadowFrame(arm, false) + (arm.lifted ? 0 : LIFTED_FIRST));
      }
    }
  });

  it("reduced motion gives the final look at once, with no transition step", () => {
    expect(sequenceFor("lift", playing, up, true)).toEqual([{ arm: up, away: false, shelf: 0, squash: null, trip: null }]);
    expect(sequenceFor("drop", up, playing, true)).toEqual([{ arm: playing, away: false, shelf: 0, squash: null, trip: null }]);
  });
});

describe("the shelf level of every step (R3-3)", () => {
  const rest = armTuple("cued", null);
  const playing = armTuple("playing", 0.5);
  const trips = (steps: readonly MotionStep[]): Trip[] => steps.flatMap((step) => (step.trip === null ? [] : [step.trip]));
  const shelves = (steps: readonly MotionStep[]) => steps.map((step) => step.shelf);

  it("a load from an empty platter has the trip's own shelf on its ticks, 13, 11, 8, 5, 3 and 0 and then 0, and the record on at its end", () => {
    const steps = sequenceFor("load", rest, rest, false, ORIGIN);
    expect(steps).toHaveLength(LOAD_TICKS + 1);
    expect(shelves(steps)).toEqual([13, 11, 8, 5, 3, 0, ...Array(LOAD_TICKS - 6).fill(0), 0]);
    expect(shelves(steps)).toEqual([...trips(steps).map((tick) => tick.shelf), 0]);
    expect(steps.at(-1)!.shelf).toBe(0);
  });

  it("a load that replaces another record, with no empty platter between, has shelf 0 on every step: no shelf was showing", () => {
    const steps = sequenceFor("load", playing, rest, false, ORIGIN, false);
    expect(steps.length).toBeGreaterThan(LOAD_TICKS + 1);
    expect(new Set(shelves(steps))).toEqual(new Set([0]));
    // The trip ticks themselves still say 13 and the rest: the step is the panel's own level.
    expect(trips(steps)[0]!.shelf).toBe(13);
    // And with the platter empty before (the default), the arm's way back to rest shows no shelf either, then the trip does.
    const fromEmpty = sequenceFor("load", playing, rest, false, ORIGIN, true);
    expect(shelves(fromEmpty).filter((shelf) => shelf !== 0)).toEqual([13, 11, 8, 5, 3]);
  });

  it("an eject keeps the panel hidden through the arm's steps and the trip, and gives it back whole on its final step", () => {
    const steps = sequenceFor("eject", playing, rest, false, ORIGIN);
    const first = steps.findIndex((step) => step.trip !== null);
    expect(first).toBeGreaterThan(0);
    expect(shelves(steps.slice(0, first))).toEqual(Array(first).fill(0));
    expect(shelves(steps.slice(first, -1))).toEqual([...Array(LOAD_TICKS - 6).fill(0), 0, 3, 5, 8, 11, 13]);
    // The panel is whole on the very tick the overlay lets go: the final step has no trip and the shelf at 16.
    const last = steps.at(-1)!;
    expect([last.trip, last.shelf, last.away]).toEqual([null, 16, true]);
  });

  it("every other transition has the record on throughout: shelf 0 on every step, the resting frame included", () => {
    for (const kind of ["changeDisc", "flip", "drop", "lift", "swing"] as const) {
      const steps = sequenceFor(kind, playing, armTuple("playing", 0.25), false, ORIGIN);
      expect(steps.length, kind).toBeGreaterThan(0);
      expect(new Set(shelves(steps)), kind).toEqual(new Set([0]));
    }
  });

  it("under reduced motion the final frame stands alone: the panel is gone with a record on and whole after an eject", () => {
    expect(shelves(sequenceFor("load", rest, rest, true, ORIGIN))).toEqual([0]);
    expect(shelves(sequenceFor("eject", playing, rest, true, ORIGIN))).toEqual([16]);
    for (const kind of ["drop", "lift", "flip", "changeDisc", "swing"] as const) expect(shelves(sequenceFor(kind, rest, rest, true, ORIGIN)), kind).toEqual([0]);
  });

  it("the load lands, with its record away false for the first time, on trip tick 42: the first step the engine calls landed", () => {
    const steps = sequenceFor("load", rest, rest, false, ORIGIN);
    const first = steps.findIndex((step) => step.trip !== null);
    const landed = steps.findIndex((step) => step.trip !== null && !step.trip.away);
    expect(landed - first + 1).toBe(42);
  });
});
