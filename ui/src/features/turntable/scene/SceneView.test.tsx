import { cleanup, render, renderHook, waitFor } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { labelFor } from "../label/archetypes";
import { createPaletteSource, type CoverPixels } from "../label/coverPalette";
import { extractPalette } from "../label/palette";
import {
  flipBodyFrame,
  flipShadowFrame,
  flipSheenFrame,
  labelFactor,
  labelRingFrame,
  labelShift,
  squashIndex,
} from "../motion/flipFrames";
import {
  GROOVE_POSES,
  LIFTED_FIRST,
  UP_FIRST,
  armFrame as armFrameOf,
  armTuple,
  labelAngle,
  shadowFrame,
} from "../motion/frames";
import { ringFrame, ringRadii, ringSquashFrame } from "../motion/rings";
import type { Squash } from "../motion/transitions";
import { changeDiscTrip, ejectTrip, loadTrip } from "../motion/trip";
import { useMotion, type Motion, type MotionFrame } from "../motion/useMotion";
import { fourSides, sides, snapshot } from "../testFixtures";
import type { TurntableViewState } from "../turntableState";
import { SQUASH_WIDTHS } from "../../../../scripts/art/sheets/flip.mjs";
import { LABEL_CLIP_IDS, SIZE_CLIP_IDS, labelClipPath, labelClipPaths, sizeClipPaths } from "./labelClip";
import { layers } from "./layout";
import { inkShadowClipPath, shadowClipPath } from "./shadowClip";
import { sheet } from "./sprites";
import type { RecordState } from "../useShownRecord";
import { SceneView } from "./SceneView";

afterEach(cleanup);

/** A hand-driven motion: tests write the frame and emit, as the engine would. */
function fakeMotion(over: Partial<MotionFrame> = {}) {
  const listeners = new Set<() => void>();
  const frame: MotionFrame = {
    arm: armTuple("idle", null),
    phase: 0,
    speed: 0,
    labelAngle: 0,
    strobe: 0,
    sheen: 0,
    away: false,
    squash: null,
    trip: null,
    outgoing: false,
    shadowLift: false,
    shelf: 16,
    ...over,
  };
  const motion: Motion = {
    frame,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    busy: { get: () => false, subscribe: () => () => undefined },
    tripping: { get: () => false, subscribe: () => () => undefined },
  };
  return { motion, frame, emit: () => listeners.forEach((l) => l()), listeners };
}

const recordState = (phase: Parameters<typeof snapshot>[0] = {}): TurntableViewState => ({
  kind: "record",
  snapshot: snapshot(phase),
  at: 0,
  sides,
  notice: null,
});
const idleState: TurntableViewState = { kind: "idle", notice: null };

const layer = (container: HTMLElement, name: string) =>
  container.querySelector<HTMLElement>(`[data-layer="${name}"]`)!;
const names = (container: HTMLElement) =>
  [...container.querySelectorAll("[data-layer]")].map((el) => el.getAttribute("data-layer"));
const prop = (el: HTMLElement, name: string) => el.style.getPropertyValue(name);
const vars = (el: HTMLElement) =>
  Object.fromEntries(
    ["--x", "--y", "--w", "--h", "--frame"].map((name) => [name, prop(el, name)]),
  );
const shadowSprite = (container: HTMLElement) => layer(container, "arm-shadow").firstElementChild as HTMLElement;
const inkSprite = (container: HTMLElement) => layer(container, "arm-shadow-ink").firstElementChild as HTMLElement;
const clipOf = (el: HTMLElement) => el.style.clipPath.replaceAll('"', "");
const fakeSource = createPaletteSource(() => new Promise<CoverPixels>(() => undefined));

function scene(state: TurntableViewState, motion: Motion) {
  return render(<SceneView state={state} motion={motion} source={fakeSource} />);
}

describe("SceneView under a panel", () => {
  const ARM_LAYERS = ["arm", "arm-shadow", "arm-shadow-ink", "arm-base"];

  it("draws no arm layer while covered and every other layer as before", () => {
    const { motion } = fakeMotion();
    const { container } = render(
      <SceneView state={idleState} motion={motion} source={fakeSource} covered />,
    );

    for (const name of ARM_LAYERS) expect(layer(container, name), name).not.toBeVisible();
    for (const name of ["chassis", "record", "cue-lever", "target-light"]) {
      expect(layer(container, name), name).toBeVisible();
    }
  });

  it("draws them again when it is not covered, with the frame the motion wrote kept", () => {
    const { motion, frame, emit } = fakeMotion();
    const { container, rerender } = render(
      <SceneView state={recordState()} motion={motion} source={fakeSource} covered />,
    );
    frame.arm = armTuple("playing", 0.5);
    emit();
    const pose = prop(layer(container, "arm"), "--frame");
    expect(pose).toBe(String(frame.arm.pose));

    rerender(<SceneView state={recordState()} motion={motion} source={fakeSource} covered={false} />);

    for (const name of ARM_LAYERS) expect(layer(container, name), name).toBeVisible();
    expect(prop(layer(container, "arm"), "--frame")).toBe(pose);
  });
});

describe("SceneView during an eject", () => {
  const rings = (container: HTMLElement) => container.querySelectorAll('[data-layer="ring"]').length;

  it("during an eject the outgoing label colours and rings stay drawn until the record leaves view", () => {
    const { motion, frame } = fakeMotion();
    const leaving = recordState() as RecordState;
    const { container, rerender } = render(
      <SceneView state={leaving} motion={motion} source={fakeSource} />,
    );
    expect(rings(container)).toBe(2);

    // The state is idle at once; the record is still on its way out, and it is `shown`.
    frame.away = false;
    rerender(<SceneView state={idleState} motion={motion} source={fakeSource} shown={leaving} />);

    expect(layer(container, "label").querySelector("svg.center-label")).not.toBeNull();
    expect(rings(container)).toBe(2);
    expect(layer(container, "bay").querySelector("img")).not.toBeNull();

    // The trip is over: nothing of the old record is kept.
    frame.away = true;
    rerender(<SceneView state={idleState} motion={motion} source={fakeSource} shown={null} />);

    expect(layer(container, "label").querySelector("svg")).toBeNull();
    expect(rings(container)).toBe(0);
    expect(layer(container, "bay").querySelector("img")).toBeNull();
  });

  it("keeps the record that is leaving only while it ejects, not for a platter that was empty", () => {
    const { motion } = fakeMotion();
    const { container } = render(
      <SceneView state={idleState} motion={motion} source={fakeSource} shown={null} />,
    );

    expect(layer(container, "label").querySelector("svg")).toBeNull();
    expect(rings(container)).toBe(0);
  });
});

describe("SceneView layers", () => {
  it("stacks the layers back to front, one ring per track boundary", () => {
    const { motion } = fakeMotion();
    const { container } = scene(recordState(), motion);

    // Side A of the fixture album has three tracks: two rings.
    expect(names(container)).toEqual([
      "chassis",
      "bay",
      "flip-mat",
      "flip-shadow",
      "spindle",
      "record",
      "flip",
      "ring",
      "ring",
      "ring-squash",
      "ring-squash",
      "ring-squash",
      "ring-squash",
      "sheen",
      "flip-sheen",
      "strobe",
      "label",
      "label-ring",
      "arm-base",
      "cue-lever",
      "arm-shadow",
      "arm-shadow-ink",
      "arm",
      "target-light",
    ]);
    // The Drop/Lift key is a real button outside the scene (G3 D1), and the speed plate is drawn in the chassis.
    for (const gone of ["key-start-stop", "key-33", "key-45"]) expect(names(container)).not.toContain(gone);
    // The frame glints are the display's own layer (above its CRT and below its text), not the scene's.
    expect(names(container)).not.toContain("display-frame");
  });

  it("places the layers from layout.json in whole art pixels", () => {
    const { motion } = fakeMotion();
    const { container } = scene(recordState(), motion);
    const at = (name: string) => vars(layer(container, name));

    expect(at("chassis")).toMatchObject({ "--x": "0", "--y": "0", "--w": "200", "--h": "300" });
    expect(at("record")).toMatchObject({ "--x": "16", "--y": "70", "--w": "125", "--h": "125" });
    expect(at("strobe")).toMatchObject({ "--x": "10", "--y": "64", "--w": "137" });
    expect(at("label")).toMatchObject({ "--x": "59", "--y": "113", "--w": "39", "--h": "39" });
    // The spindle is the 5 x 5 sprite on the platter's middle (anchors.spindle 78, 132 on its own middle pixel).
    expect(at("spindle")).toMatchObject({ "--x": "76", "--y": "130", "--w": "5", "--h": "5", "--frame": "0" });
    expect(at("arm-base")).toMatchObject({ "--x": "148", "--y": "63", "--w": "42" });
    expect(at("cue-lever")).toMatchObject({ "--x": "179", "--y": "90", "--w": "11", "--h": "16" });
    expect(at("target-light")).toMatchObject({ "--x": "178", "--y": "178", "--w": "8", "--h": "12" });
    // The arm frame is anchored on the arm pivot (169, 84) at its anchor (77, 22).
    expect(at("arm")).toMatchObject({ "--x": "92", "--y": "62", "--w": "94", "--h": "121" });
  });

  it("is decorative: hidden from assistive technology with nothing focusable", () => {
    const { motion } = fakeMotion();
    const { container } = scene(recordState(), motion);

    expect(container.firstElementChild).toHaveAttribute("aria-hidden", "true");
    expect(
      container.querySelectorAll("a, button, input, select, textarea, [tabindex]"),
    ).toHaveLength(0);
  });

  it("shows the real cover in the bay, and no cover without a record", () => {
    const { motion } = fakeMotion();
    const withRecord = scene(recordState(), motion);
    const cover = layer(withRecord.container, "bay").querySelector("img");
    expect(cover).toHaveAttribute("src", "https://i.scdn.co/image/a1");
    expect(cover).toHaveAttribute("alt", "");
    cleanup();

    const empty = scene(idleState, motion);
    expect(layer(empty.container, "bay").querySelector("img")).toBeNull();
  });

  it("leaves the bay empty while the sleeve is out", () => {
    const { motion } = fakeMotion();
    const { container, rerender } = render(
      <SceneView state={recordState()} motion={motion} bayEmpty />,
    );

    expect(layer(container, "bay").querySelector("img")).toBeNull();

    rerender(<SceneView state={recordState()} motion={motion} />);
    expect(layer(container, "bay").querySelector("img")).not.toBeNull();
  });

  it("puts the centre label of the album in the label layer", () => {
    const { motion } = fakeMotion();
    const { container } = scene(recordState(), motion);

    expect(layer(container, "label").querySelector("svg.center-label")).not.toBeNull();
    cleanup();
    const empty = scene(idleState, motion);
    expect(layer(empty.container, "label").querySelector("svg")).toBeNull();
  });

  it("clips the centre label to the inside of the ring, on the art pixel grid and not turning with the label", () => {
    const { motion } = fakeMotion();
    const { container } = scene(recordState(), motion);

    const clip = container.querySelector("#elepe-label-clip");
    expect(clip).toHaveAttribute("clipPathUnits", "objectBoundingBox");
    expect(clip?.querySelector("path")).toHaveAttribute("d", labelClipPath());
    // The clip is on the layer, which only slides; the turning label is the svg inside it.
    expect(clipOf(layer(container, "label"))).toBe("url(#elepe-label-clip)");
    expect(layer(container, "label").className).not.toContain("scene__spin");
  });

  it("draws the rings of the side on the platter at their radii", () => {
    const { motion } = fakeMotion();
    const { container } = scene(recordState(), motion);

    const expected = ringRadii([300_000, 300_000, 300_000]).map(ringFrame);
    const drawn = [...container.querySelectorAll<HTMLElement>('[data-layer="ring"]')].map((el) =>
      Number(prop(el, "--frame")),
    );
    expect(drawn).toEqual(expected);
  });
});

describe("SceneView motion", () => {
  it("playing: arm on its groove, its shadow drawn, lever down, light off, label and strobe turning", () => {
    const { motion } = fakeMotion({
      arm: armTuple("playing", 0.5),
      labelAngle: 90,
      strobe: 3,
      sheen: 2,
    });
    const { container } = scene(recordState(), motion);

    expect(prop(layer(container, "arm"), "--frame")).toBe("16");
    expect(layer(container, "arm-shadow")).toBeVisible();
    expect(prop(shadowSprite(container), "--frame")).toBe("16");
    expect(prop(layer(container, "cue-lever"), "--frame")).toBe("0");
    expect(prop(layer(container, "target-light"), "--frame")).toBe("0");
    expect(prop(layer(container, "label"), "--angle")).toBe("90deg");
    expect(prop(layer(container, "strobe"), "--frame")).toBe("3");
    expect(prop(layer(container, "sheen"), "--frame")).toBe("2");
  });

  it("paused: the lifted arm over its ground shadow, lever up, light on", () => {
    const { motion } = fakeMotion({ arm: armTuple("needle_up", 0.5) });
    const { container } = scene(recordState({ phase: "needle_up" }), motion);

    expect(layer(container, "arm-shadow")).toBeVisible();
    expect(prop(layer(container, "arm"), "--frame")).toBe(String(LIFTED_FIRST + 16));
    expect(prop(shadowSprite(container), "--frame")).toBe(String(UP_FIRST + 16));
    expect(prop(layer(container, "cue-lever"), "--frame")).toBe("1");
    expect(prop(layer(container, "target-light"), "--frame")).toBe("1");
  });

  it("draws the B2 frame of the arm's pose with no offset, in every state", () => {
    for (const phase of ["playing", "needle_up", "runout", "cued"] as const) {
      const arm = armTuple(phase, 0.4);
      const { motion } = fakeMotion({ arm });
      const { container, unmount } = scene(recordState(), motion);

      const sprite = shadowSprite(container);
      expect([phase, prop(sprite, "--frame")]).toEqual([phase, String(shadowFrame(arm))]);
      expect([phase, prop(sprite, "--ox"), prop(sprite, "--oy")]).toEqual([phase, "", ""]);
      expect(layer(container, "arm-shadow")).toBeVisible();
      unmount();
    }
  });

  it("places the shadow frame on the arm pivot: 97 x 124, 3 px more than the arm frame (the float reaches offset 3)", () => {
    const { motion } = fakeMotion();
    const { container } = scene(recordState(), motion);

    expect(vars(layer(container, "arm-shadow"))).toMatchObject({ "--x": "92", "--y": "62", "--w": "97", "--h": "124" });
    expect(vars(shadowSprite(container))).toMatchObject({ "--x": "0", "--y": "0", "--w": "97", "--h": "124" });
  });

  it("clips the shade shadow to outside the platter circle", () => {
    const { motion } = fakeMotion();
    const { container } = scene(recordState(), motion);

    const clip = container.querySelector("clipPath");
    expect(clip).toHaveAttribute("clipPathUnits", "objectBoundingBox");
    expect(clip?.querySelector("path")).toHaveAttribute("clip-rule", "evenodd");
    expect(clip?.querySelector("path")).toHaveAttribute("d", shadowClipPath());
    expect(clipOf(layer(container, "arm-shadow"))).toBe(`url(#${clip?.id})`);
  });

  it("inside the platter the shadow is drawn in ink and outside in shade", () => {
    const { motion } = fakeMotion();
    const { container } = scene(recordState(), motion);

    // Two clips, one per tone: the chassis side keeps the shade frame, the platter side the ink one.
    const [outside, inside] = Array.from(container.querySelectorAll("clipPath"));
    expect(outside!.id).not.toBe(inside!.id);
    expect(inside!.querySelector("path")).toHaveAttribute("d", inkShadowClipPath());
    expect(clipOf(layer(container, "arm-shadow"))).toBe(`url(#${outside!.id})`);
    expect(clipOf(layer(container, "arm-shadow-ink"))).toBe(`url(#${inside!.id})`);

    // The shade one paints the sheet's own shade pixels; the ink one paints the sheet as an alpha mask in ink.
    const [shade, ink] = [shadowSprite(container), inkSprite(container)];
    const url = `url("${sheet("arm-shadow").url}")`;
    expect(shade.style.backgroundImage).toBe(url);
    expect(shade.className).not.toContain("scene__ink");
    expect(ink.style.maskImage).toBe(url);
    expect(ink.style.backgroundImage).toBe("");
    expect(ink.className).toContain("scene__ink");
    expect(layer(container, "arm-shadow-ink").className).toContain("scene__shadow");
  });

  it("the ink shadow uses the same frame as the shade one, in every state, and the same box", () => {
    for (const phase of ["playing", "needle_up", "runout", "cued"] as const) {
      const arm = armTuple(phase, 0.4);
      const { motion } = fakeMotion({ arm });
      const { container, unmount } = scene(recordState(), motion);

      expect([phase, prop(inkSprite(container), "--frame")]).toEqual([phase, String(shadowFrame(arm))]);
      expect([phase, prop(inkSprite(container), "--frame")]).toEqual([phase, prop(shadowSprite(container), "--frame")]);
      expect([phase, prop(inkSprite(container), "--ox"), prop(inkSprite(container), "--oy")]).toEqual([phase, "", ""]);
      expect(vars(layer(container, "arm-shadow-ink"))).toEqual(vars(layer(container, "arm-shadow")));
      expect(vars(inkSprite(container))).toEqual(vars(shadowSprite(container)));
      for (const name of ["--fw", "--fh", "--count"]) expect(prop(inkSprite(container), name)).toBe(prop(shadowSprite(container), name));
      unmount();
    }
  });

  it("the shade and the ink shadow layers show the float frame (38 + pose) when the frame is lifted and the pose's B2 frame when it is not, always the same frame", () => {
    for (const pose of [0, 1, 16, 31, 32]) {
      const arm = { ...armTuple("playing", 0), pose };
      const fake = fakeMotion({ arm, shadowLift: false });
      const { container, unmount } = scene(recordState(), fake.motion);
      const frames = () => [prop(shadowSprite(container), "--frame"), prop(inkSprite(container), "--frame")];

      expect(frames(), `pose ${pose} seated`).toEqual([String(pose), String(pose)]);
      fake.frame.shadowLift = true;
      fake.emit();
      expect(frames(), `pose ${pose} lifted`).toEqual([String(LIFTED_FIRST + pose), String(LIFTED_FIRST + pose)]);
      fake.frame.shadowLift = false;
      fake.emit();
      expect(frames(), `pose ${pose} seated again`).toEqual([String(pose), String(pose)]);
      unmount();
    }
  });

  it("with the needle up at a groove pose the arm layer shows the lifted frame (38 + pose) and the shade and the ink shadow layers show the same needle-up frame (71 + pose)", () => {
    for (const progress of [0, 0.25, 0.5, 1]) {
      const arm = armTuple("needle_up", progress);
      const fake = fakeMotion({ arm });
      const { container, unmount } = scene(recordState({ phase: "needle_up" }), fake.motion);

      expect(prop(layer(container, "arm"), "--frame"), `progress ${progress}`).toBe(String(LIFTED_FIRST + arm.pose));
      expect(prop(shadowSprite(container), "--frame")).toBe(String(UP_FIRST + arm.pose));
      expect(prop(inkSprite(container), "--frame")).toBe(String(UP_FIRST + arm.pose));
      // The look is steady: the float cannot be written over it, with or without a lift in the frame.
      fake.frame.shadowLift = true;
      fake.emit();
      expect(prop(shadowSprite(container), "--frame")).toBe(String(UP_FIRST + arm.pose));
      expect(prop(inkSprite(container), "--frame")).toBe(String(UP_FIRST + arm.pose));
      unmount();
    }
  });

  it("the look changes only the frames: the arm layer, the lever, the light and the shadow boxes keep their places", () => {
    const fake = fakeMotion({ arm: { ...armTuple("playing", 0.5) } });
    const { container } = scene(recordState(), fake.motion);
    const places = () =>
      ["arm", "arm-shadow", "arm-shadow-ink", "cue-lever", "target-light"].map((name) => ({
        name,
        rest: layer(container, name).style.cssText.replace(/--frame:\s*[^;]*;?\s*/g, "").trim(),
      }));
    const seated = places();

    fake.frame.arm = armTuple("needle_up", 0.5);
    fake.emit();

    expect(places()).toEqual(seated);
    expect(prop(layer(container, "cue-lever"), "--frame")).toBe("1");
    expect(prop(layer(container, "target-light"), "--frame")).toBe("1");
  });

  it("no lifted frame in runout, cued at rest or on a swing pose: the arm and its shadow are their own frames", () => {
    for (const pose of [GROOVE_POSES, 34, 35, 36, 37]) {
      const fake = fakeMotion({ arm: { pose, lifted: true, lever: "up", light: "on" } });
      const { container, unmount } = scene(recordState(), fake.motion);
      expect([pose, prop(layer(container, "arm"), "--frame")]).toEqual([pose, String(pose)]);
      expect([pose, prop(shadowSprite(container), "--frame")]).toEqual([pose, String(pose)]);
      expect([pose, prop(inkSprite(container), "--frame")]).toEqual([pose, String(pose)]);
      unmount();
    }
  });

  it("the float never moves the arm: the arm layer keeps the pose's own frame, never a lifted index", () => {
    for (const pose of [0, 16, 32]) {
      const fake = fakeMotion({ arm: { ...armTuple("playing", 0), pose }, shadowLift: true });
      const { container, unmount } = scene(recordState(), fake.motion);
      expect(prop(layer(container, "arm"), "--frame")).toBe(String(pose));
      expect(Number(prop(layer(container, "arm"), "--frame"))).toBeLessThan(LIFTED_FIRST);
      unmount();
    }
  });

  it("a pose with no float frame (runout, rest, swing) draws its own frame even if the frame is lifted", () => {
    for (const pose of [GROOVE_POSES, 34, 35, 36, 37]) {
      const fake = fakeMotion({ arm: { ...armTuple("playing", 0), pose }, shadowLift: true });
      const { container, unmount } = scene(recordState(), fake.motion);
      expect(prop(shadowSprite(container), "--frame")).toBe(String(pose));
      expect(prop(inkSprite(container), "--frame")).toBe(String(pose));
      unmount();
    }
  });

  it("the shadow is never translated: the lift writes only --frame, so the box, the sprites and their clips stay where they are", () => {
    const fake = fakeMotion({ arm: armTuple("playing", 0.5), shadowLift: false });
    const { container } = scene(recordState(), fake.motion);
    const parts = () =>
      [layer(container, "arm-shadow"), layer(container, "arm-shadow-ink"), shadowSprite(container), inkSprite(container)];
    /** Every declaration of an element except its frame, with the geometry and the clip read out one by one. */
    const placed = (el: HTMLElement) => ({
      rest: el.style.cssText.replace(/--frame:\s*[^;]*;?\s*/g, "").trim(),
      geometry: ["left", "top", "width", "height", "transform", "translate", "clip-path", "--x", "--y", "--w", "--h", "--ox", "--oy"].map(
        (name) => [name, prop(el, name)],
      ),
    });
    const before = parts().map(placed);
    const framesBefore = parts().map((el) => prop(el, "--frame"));

    fake.frame.shadowLift = true;
    fake.emit();

    expect(parts().map(placed)).toEqual(before);
    // The shadow sprites changed frame and nothing else; the box layers carry no frame of their own.
    const framesAfter = parts().map((el) => prop(el, "--frame"));
    expect(framesAfter[2]).not.toBe(framesBefore[2]);
    expect(framesAfter[3]).not.toBe(framesBefore[3]);
    expect([framesAfter[0], framesAfter[1]]).toEqual([framesBefore[0], framesBefore[1]]);
    for (const el of parts()) {
      expect(prop(el, "--ox")).toBe("");
      expect(prop(el, "--oy")).toBe("");
      expect(el.style.transform).toBe("");
    }
  });

  it("moves the ink shadow with the shade one as the frame is written", () => {
    const fake = fakeMotion({ arm: armTuple("playing", 0) });
    const { container } = scene(recordState(), fake.motion);
    expect(prop(inkSprite(container), "--frame")).toBe("0");

    fake.frame.arm = armTuple("playing", 1);
    fake.emit();

    expect(prop(inkSprite(container), "--frame")).toBe("32");
    expect(prop(shadowSprite(container), "--frame")).toBe("32");
  });

  it("follows the frame as it is written, without rendering again", () => {
    const fake = fakeMotion({ arm: armTuple("playing", 0), labelAngle: 0 });
    const { container } = scene(recordState(), fake.motion);
    expect(prop(layer(container, "arm"), "--frame")).toBe("0");

    fake.frame.arm = armTuple("playing", 1);
    fake.frame.labelAngle = 270;
    fake.emit();

    expect(prop(layer(container, "arm"), "--frame")).toBe("32");
    expect(prop(layer(container, "label"), "--angle")).toBe("270deg");
  });

  it("writes the label angle only when the step changes: 24 writes in a turn and none between steps, always a multiple of 15 degrees", () => {
    const fake = fakeMotion({ arm: armTuple("playing", 0.5), labelAngle: labelAngle(0) });
    const { container } = scene(recordState(), fake.motion);
    const label = layer(container, "label");
    const watcher = new MutationObserver(() => undefined);
    watcher.observe(label, { attributes: true });

    // One turn in frames of about 3.3 degrees (270 a turn), then the first frame of the next turn.
    const written: string[] = [];
    for (let frame = 1; frame <= 270; frame++) {
      fake.frame.labelAngle = labelAngle((frame / 270) % 1);
      fake.emit();
      if (watcher.takeRecords().length > 0) written.push(prop(label, "--angle"));
    }
    watcher.disconnect();

    expect(written).toHaveLength(24);
    expect(written.at(-1)).toBe("0deg");
    for (const value of written) expect(parseFloat(value) % 15, value).toBe(0);
  });

  it("marks the root while the disc is off the platter, and writes nothing of the old slide: no data-slide, no --dx and no --dy", () => {
    const fake = fakeMotion({ away: false });
    const { container } = scene(recordState(), fake.motion);
    const root = container.firstElementChild as HTMLElement;
    expect(root).not.toHaveAttribute("data-away");

    fake.frame.away = true;
    fake.emit();
    expect(root).toHaveAttribute("data-away", "");

    fake.frame.away = false;
    fake.emit();
    expect(root).not.toHaveAttribute("data-away");
    for (const gone of ["data-slide"]) expect(root).not.toHaveAttribute(gone);
    for (const gone of ["--dx", "--dy"]) expect(prop(root, gone), gone).toBe("");
  });

  it("writes data-away only when it changes, so a still frame touches nothing", () => {
    const fake = fakeMotion({ away: true });
    const { container } = scene(recordState(), fake.motion);
    const root = container.firstElementChild as HTMLElement;
    expect(root).toHaveAttribute("data-away");
    const watcher = new MutationObserver(() => undefined);
    watcher.observe(root, { attributes: true });

    fake.emit();
    fake.emit();

    expect(watcher.takeRecords()).toHaveLength(0);
    watcher.disconnect();
  });

  it("keeps the side that is leaving on the platter, drawn from the first frame it is not outgoing", () => {
    // Side C has four tracks (three rings); side A has two (one ring).
    const shaped = {
      ...fourSides,
      sides: fourSides.sides.map((side, index) =>
        index === 2 ? { ...side, tracks: [1, 2, 3, 4].map((n) => ({ title: `t${n}`, duration_ms: 150_000 })) } : side,
      ),
    };
    const on = (side: number): TurntableViewState => ({
      kind: "record",
      snapshot: snapshot({ phase: "cued", side }),
      at: 0,
      sides: shaped,
      notice: null,
    });
    const frames = (container: HTMLElement, name: string) =>
      [...container.querySelectorAll<HTMLElement>(`[data-layer="${name}"]`)].map((el) => Number(prop(el, "--frame")));
    const fake = fakeMotion();
    const { container, rerender } = scene(on(0), fake.motion);
    const root = container.firstElementChild as HTMLElement;

    fake.frame.outgoing = true;
    rerender(<SceneView state={on(2)} motion={fake.motion} source={fakeSource} />);
    fake.emit();
    expect(root).toHaveAttribute("data-outgoing", "");
    expect(frames(container, "ring-outgoing")).toEqual(ringRadii([300_000, 300_000]).map(ringFrame));
    expect(frames(container, "ring")).toEqual(ringRadii([150_000, 150_000, 150_000, 150_000]).map(ringFrame));

    // Squashed, the side that is leaving is still the one that is outgoing, until the edge has passed.
    fake.frame.squash = { width: 35, half: "before", lift: 2 };
    fake.emit();
    expect(root).toHaveAttribute("data-squash", "35");
    expect(root).toHaveAttribute("data-outgoing", "");

    fake.frame.outgoing = false;
    fake.frame.squash = { width: 35, half: "after", lift: 2 };
    fake.emit();
    expect(root).not.toHaveAttribute("data-outgoing");
    expect(root).toHaveAttribute("data-squash", "35");
  });

  it("writes the target light only when the arm state changes", () => {
    const fake = fakeMotion({ arm: armTuple("playing", 0) });
    const { container } = scene(recordState(), fake.motion);
    const light = layer(container, "target-light");
    const watcher = new MutationObserver(() => undefined);
    watcher.observe(light, { attributes: true });

    for (let angle = 0; angle < 360; angle += 30) {
      fake.frame.labelAngle = angle;
      fake.frame.arm = armTuple("playing", angle / 360);
      fake.emit();
    }
    expect(watcher.takeRecords()).toHaveLength(0);

    fake.frame.arm = armTuple("needle_up", 0.5);
    fake.emit();
    expect(watcher.takeRecords().length).toBeGreaterThan(0);
    watcher.disconnect();
  });

  it("stops listening when it goes away", () => {
    const fake = fakeMotion();
    const { unmount } = scene(recordState(), fake.motion);
    expect(fake.listeners.size).toBe(1);

    unmount();

    expect(fake.listeners.size).toBe(0);
  });
});

/** The rules of scene.css that hide a layer: jsdom does not load the stylesheet, so the tests apply them by selector. */
const HIDING = [
  ...readFileSync(join(process.cwd(), "src/features/turntable/scene/scene.css"), "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .matchAll(/([^{}]+)\{([^}]*)\}/g),
]
  .filter(([, , body]) => /display:\s*none/.test(body!))
  .flatMap(([, selectors]) => selectors!.split(",").map((selector) => selector.trim()));

describe("SceneView draws the label of the record on the platter (R4-7)", () => {
  const pixels = (): CoverPixels => {
    const data = new Uint8ClampedArray(8 * 8 * 4);
    for (let i = 0; i < 64; i++) data.set(i % 8 < 4 ? [200, 30, 30, 255] : [30, 30, 200, 255], i * 4);
    return { data, width: 8, height: 8 };
  };
  const palette = extractPalette(pixels().data, 8, 8);
  const source = createPaletteSource(async () => pixels());
  const on = (side: number): TurntableViewState => ({
    kind: "record",
    snapshot: snapshot({ phase: "cued", side, track: null, track_ms: null, side_ms: null }),
    at: 0,
    sides: fourSides,
    notice: null,
  });
  const fills = (el: Element) => [...el.querySelectorAll(":scope > circle, :scope > polygon")].map((shape) => shape.getAttribute("fill"));
  const wanted = (record: 1 | 2) => labelFor(fourSides.album_id, palette, record).shapes.map((shape) => shape.fill ?? "none");
  const shown = (el: HTMLElement) => !HIDING.some((selector) => el.matches(selector));
  /** The labels of the scene's label layer that the style sheet shows. */
  const visible = (container: HTMLElement) =>
    [...layer(container, "label").querySelectorAll<HTMLElement>("svg.center-label")].filter(shown);
  const settled = (container: HTMLElement) =>
    waitFor(() => expect(layer(container, "label").querySelector("svg.center-label")).not.toHaveAttribute("data-archetype", "plain"));

  /** The two records of the album have labels that tell apart, or every case below would pass with one label. */
  const twoLabels = () => expect(wanted(2)).not.toEqual(wanted(1));

  it("A and B share a label and C and D the other, with the physical record of SideView.disc", async () => {
    twoLabels();
    for (const [side, record] of [[0, 1], [1, 1], [2, 2], [3, 2]] as const) {
      const view = render(<SceneView state={on(side)} motion={fakeMotion().motion} source={source} />);
      await settled(view.container);

      expect(fourSides.sides[side]!.disc, `side ${side}`).toBe(record);
      expect(visible(view.container), `side ${side}`).toHaveLength(1);
      expect(fills(visible(view.container)[0]!), `side ${side}`).toEqual(wanted(record));
      view.unmount();
    }
  });

  it("a disc change keeps the old label through the hold and up to trip tick 30, and has the new one from tick 31 (the rings' own tick)", async () => {
    twoLabels();
    const fake = fakeMotion({ arm: armTuple("cued", null) });
    const view = render(<SceneView state={on(0)} motion={fake.motion} source={source} />);
    await settled(view.container);
    expect(fills(visible(view.container)[0]!)).toEqual(wanted(1));

    // The state is on side C from the first tick of the hold, and the motion says the side that is leaving is still drawn.
    view.rerender(<SceneView state={on(2)} motion={fake.motion} source={source} />);
    fake.frame.outgoing = true;
    fake.emit();
    expect(visible(view.container).map(fills), "the hold").toEqual([wanted(1)]);

    for (const [index, tick] of changeDiscTrip().entries()) {
      fake.frame.trip = tick;
      fake.frame.away = tick.away;
      fake.frame.outgoing = index < 30;
      fake.emit();
      expect(visible(view.container).map(fills), `tick ${index + 1}`).toEqual([wanted(index < 30 ? 1 : 2)]);
    }

    fake.frame.trip = null;
    fake.frame.away = false;
    fake.frame.outgoing = false;
    fake.emit();
    expect(visible(view.container).map(fills), "at rest").toEqual([wanted(2)]);
  });

  it("a flip changes no label: the same record is drawn before, during and after it", async () => {
    twoLabels();
    const fake = fakeMotion({ arm: armTuple("cued", null) });
    const view = render(<SceneView state={on(0)} motion={fake.motion} source={source} />);
    await settled(view.container);

    view.rerender(<SceneView state={on(1)} motion={fake.motion} source={source} />);
    for (const outgoing of [true, false]) {
      fake.frame.outgoing = outgoing;
      fake.emit();
      expect(layer(view.container, "label").querySelectorAll("svg.center-label"), String(outgoing)).toHaveLength(1);
      expect(visible(view.container).map(fills), String(outgoing)).toEqual([wanted(1)]);
    }
  });

  it("draws one label at rest: the one of the record that left is not in the picture once the side has changed and the motion is done", async () => {
    twoLabels();
    const fake = fakeMotion({ arm: armTuple("cued", null) });
    const view = render(<SceneView state={on(0)} motion={fake.motion} source={source} />);
    await settled(view.container);
    view.rerender(<SceneView state={on(2)} motion={fake.motion} source={source} />);
    fake.frame.outgoing = false;
    fake.emit();

    expect(visible(view.container)).toHaveLength(1);
    expect(fills(visible(view.container)[0]!)).toEqual(wanted(2));
  });
});

describe("SceneView draws the squashed record (R2-D8)", () => {
  const durations = {
    a: [100_000, 200_000, 300_000],
    b: [150_000, 100_000, 150_000, 200_000],
  };
  const [radiiA, radiiB] = [ringRadii(durations.a), ringRadii(durations.b)];
  const flipSides = {
    ...fourSides,
    sides: fourSides.sides.map((side, index) => {
      const own = index === 0 ? durations.a : index === 1 ? durations.b : null;
      return own === null ? side : { ...side, tracks: own.map((duration_ms, n) => ({ title: `t${n}`, duration_ms })) };
    }),
  };
  const on = (side: number): TurntableViewState => ({
    kind: "record",
    snapshot: snapshot({ phase: "cued", side, track: null, track_ms: null, side_ms: null }),
    at: 0,
    sides: flipSides,
    notice: null,
  });

  /** The nine looks of a flip, as the sequence plays them. */
  const look = (width: Squash["width"], half: Squash["half"], lift: Squash["lift"]): Squash => ({ width, half, lift });
  const LOOKS = [
    look(100, "before", 1),
    look(100, "before", 2),
    look(70, "before", 2),
    look(35, "before", 2),
    look("edge", "before", 2),
    look(35, "after", 2),
    look(70, "after", 2),
    look(100, "after", 2),
    look(100, "after", 1),
  ];
  const DISC = [
    "flip-shadow",
    "record",
    "flip",
    "ring",
    "ring-outgoing",
    "ring-squash",
    "ring-squash-outgoing",
    "sheen",
    "flip-sheen",
    "label",
    "label-ring",
  ];

  /** A scene that has changed from side A to side B and is shown each look of the flip, as the engine writes it. */
  function flipping() {
    const fake = fakeMotion({ arm: armTuple("cued", null) });
    const view = scene(on(0), fake.motion);
    view.rerender(<SceneView state={on(1)} motion={fake.motion} source={fakeSource} />);
    const root = view.container.firstElementChild as HTMLElement;
    const show = (squash: Squash | null, sheen = 0) => {
      fake.frame.squash = squash;
      fake.frame.outgoing = squash?.half === "before";
      fake.frame.sheen = sheen;
      fake.emit();
    };
    return { ...view, fake, root, show };
  }

  const shown = (el: HTMLElement) => !HIDING.some((selector) => el.matches(selector));
  const drawn = (container: HTMLElement) =>
    [...container.querySelectorAll<HTMLElement>("[data-layer]")].filter(shown);
  const discDrawn = (container: HTMLElement) =>
    drawn(container).filter((el) => DISC.includes(el.dataset.layer!));
  const frames = (container: HTMLElement, ...names: string[]) =>
    drawn(container)
      .filter((el) => names.includes(el.dataset.layer!))
      .map((el) => Number(prop(el, "--frame")));
  const stack = (container: HTMLElement) =>
    [...new Set(discDrawn(container).map((el) => el.dataset.layer))];

  it("the root carries data-squash in place of data-flip: 100, 70, 35 or edge, and none outside a flip", () => {
    const { root, show } = flipping();
    expect(root).not.toHaveAttribute("data-squash");

    for (const squash of LOOKS) {
      show(squash);
      expect(root).toHaveAttribute("data-squash", String(squash.width));
      expect(root).not.toHaveAttribute("data-flip");
    }
    show(null);
    expect(root).not.toHaveAttribute("data-squash");
    expect(root).not.toHaveAttribute("data-flip");
  });

  it("--lift is the look's whole art pixels, zero outside a flip, and the shadow stays at the record's seat", () => {
    const { container, root, show } = flipping();
    const seat = () => {
      const shadow = layer(container, "flip-shadow");
      return [prop(root, "--shadow"), prop(shadow, "--shadow"), prop(shadow, "--y")];
    };
    const seated = ["", "", prop(layer(container, "record"), "--y")];
    expect([prop(root, "--lift"), ...seat()]).toEqual(["0", ...seated]);

    for (const squash of LOOKS) {
      show(squash);
      expect([prop(root, "--lift"), ...seat()]).toEqual([String(squash.lift), ...seated]);
    }
    show(null);
    expect([prop(root, "--lift"), ...seat()]).toEqual(["0", ...seated]);
  });

  it("two sides of different radii: each half draws its own ring set", () => {
    const { container, show } = flipping();
    // The two sets differ in radius and in count, so nothing of one can pass for the other.
    expect(radiiA).not.toEqual(radiiB);
    expect(radiiA.filter((radius) => radiiB.includes(radius))).toEqual([]);

    for (const squash of LOOKS.filter(({ width }) => width === 70 || width === 35)) {
      show(squash);
      const index = squashIndex(squash.width as 70 | 35);
      const [mine, other] = squash.half === "before" ? [radiiA, radiiB] : [radiiB, radiiA];
      const [mineName, otherName] =
        squash.half === "before" ? ["ring-squash-outgoing", "ring-squash"] : ["ring-squash", "ring-squash-outgoing"];
      const label = `${squash.width} ${squash.half}`;

      expect([label, frames(container, mineName)]).toEqual([label, mine.map((radius) => ringSquashFrame(radius, index))]);
      expect([label, frames(container, otherName)]).toEqual([label, []]);
      // No layer of the other side's radius is drawn at all, at either width, and no full-width ring.
      const wrong = other.flatMap((radius) => [0, 1].map((at) => ringSquashFrame(radius, at)));
      expect(frames(container, "ring-squash", "ring-squash-outgoing").filter((frame) => wrong.includes(frame))).toEqual([]);
      expect(frames(container, "ring", "ring-outgoing")).toEqual([]);
    }
  });

  it("the rings after the edge are ringRadii of side B's own track durations, never side A's rings mirrored or reused", () => {
    const { container, show } = flipping();

    for (const squash of LOOKS.filter(({ half, width }) => half === "after" && (width === 70 || width === 35))) {
      show(squash);
      const index = squashIndex(squash.width as 70 | 35);
      const after = frames(container, "ring-squash", "ring-squash-outgoing");
      show(look(squash.width, "before", 2));
      const before = frames(container, "ring-squash", "ring-squash-outgoing");

      expect(after).toEqual(ringRadii(durations.b).map((radius) => ringSquashFrame(radius, index)));
      expect(after).not.toEqual(before);
      expect(after).toHaveLength(radiiB.length);
      expect(before).toHaveLength(radiiA.length);
      expect(radiiA.length).not.toBe(radiiB.length);
    }
    // The real record that widens back to 100 % is the new side's own rings too.
    show(look(100, "after", 2));
    expect(frames(container, "ring", "ring-outgoing")).toEqual(ringRadii(durations.b).map(ringFrame));
  });

  it("the record, its rings and the label ring are whole art pixels on every frame: every size, position and frame is an integer and one the sheets hold", () => {
    const { container, root, show } = flipping();

    for (const squash of [...LOOKS, null]) {
      show(squash, 3);
      const where = `${squash?.width} ${squash?.half} ${squash?.lift}`;
      expect([where, "--lift", prop(root, "--lift")]).toEqual([where, "--lift", expect.stringMatching(/^-?\d+$/)]);
      for (const el of container.querySelectorAll<HTMLElement>("[data-layer]")) {
        for (const name of ["--x", "--y", "--w", "--h"]) {
          expect([where, el.dataset.layer, name, Number.isInteger(Number(prop(el, name)))]).toEqual([where, el.dataset.layer, name, true]);
        }
        if (prop(el, "--frame") === "" || prop(el, "--count") === "") continue;
        const frame = Number(prop(el, "--frame"));
        expect([where, el.dataset.layer, Number.isInteger(frame) && frame >= 0 && frame < Number(prop(el, "--count"))]).toEqual([
          where,
          el.dataset.layer,
          true,
        ]);
      }
    }
  });

  it("the lift raises the record, the rings and the label together by the same whole number of art pixels, and the shadow stays seated", () => {
    const { container, root, show } = flipping();
    show(look(70, "before", 2));
    const seated = Number(prop(layer(container, "record"), "--y"));

    // Every layer of the disc takes the one --lift from the root (the stylesheet moves them by it) and none has a lift of its own.
    for (const name of ["record", "flip", "sheen", "flip-sheen", "label", "label-ring"]) {
      const el = layer(container, name);
      expect([name, el.className]).toEqual([name, expect.stringContaining("scene__disc")]);
      const own = name.startsWith("label") ? layers.label.y : seated;
      expect([name, Number(prop(el, "--y")), el.style.transform]).toEqual([name, own, ""]);
    }
    for (const el of container.querySelectorAll<HTMLElement>('[data-layer^="ring"]')) {
      expect(el.className).toContain("scene__disc");
      expect([Number(prop(el, "--y")), el.style.transform]).toEqual([seated, ""]);
    }
    // The shadow is not a disc layer: it does not rise with the record, it stays seated.
    const shadow = layer(container, "flip-shadow");
    expect(shadow.className).not.toContain("scene__disc");
    expect(shadow.className).toContain("scene__flip-shadow");
    expect([Number(prop(shadow, "--y")), shadow.style.transform]).toEqual([seated, ""]);
    expect(prop(root, "--shadow")).toBe("");
  });

  it("at 70 and 35 percent the body is the flip sheet's frame in place of the record, with its sheen overlay over the rings and the sheen layer hidden", () => {
    const { container, show } = flipping();

    for (const width of [70, 35] as const) {
      for (const sheen of [0, 1, 2, 3]) {
        show(look(width, "before", 2), sheen);
        expect(stack(container)).toEqual(["flip-shadow", "flip", "ring-squash-outgoing", "flip-sheen", "label", "label-ring"]);
        expect(frames(container, "flip")).toEqual([flipBodyFrame(width)]);
        expect(frames(container, "flip-shadow")).toEqual([flipShadowFrame(width)]);
        // The sheen frame in effect squashed to this width: 7 + 4 x widthIndex + k.
        expect(frames(container, "flip-sheen")).toEqual([7 + 4 * squashIndex(width) + sheen]);
        expect(frames(container, "flip-sheen")).toEqual([flipSheenFrame(width, sheen)]);
      }
    }
  });

  it("the edge frame draws only the edge and its shadow: no rings, no label, no sheen", () => {
    const { container, show } = flipping();
    show(look("edge", "before", 2), 2);

    expect(stack(container)).toEqual(["flip-shadow", "flip"]);
    expect(frames(container, "flip")).toEqual([flipBodyFrame("edge")]);
    expect(frames(container, "flip-shadow")).toEqual([flipShadowFrame("edge")]);
    expect(drawn(container).map((el) => el.dataset.layer)).not.toEqual(expect.arrayContaining(["record"]));
  });

  it("before the edge at 100 percent the real record and the real rings are drawn, so a raised record is the seated record raised", () => {
    const { container, show } = flipping();

    show(look(100, "before", 1));
    expect(stack(container)).toEqual(["flip-shadow", "record", "ring-outgoing", "sheen", "label", "label-ring"]);
    expect(frames(container, "ring-outgoing")).toEqual(radiiA.map(ringFrame));
    expect(frames(container, "flip-shadow")).toEqual([flipShadowFrame(100)]);

    // And once the record is back to full width the new side's rings are the ones drawn, lowered.
    for (const squash of [look(100, "after", 2), look(100, "after", 1)]) {
      show(squash);
      expect(stack(container)).toEqual(["flip-shadow", "record", "ring", "sheen", "label", "label-ring"]);
      expect(frames(container, "ring")).toEqual(radiiB.map(ringFrame));
    }
  });

  it("the label and its ring are drawn at 100, 70 and 35 percent and hidden on the edge frame", () => {
    const { container, show } = flipping();

    for (const squash of LOOKS) {
      show(squash);
      const at = drawn(container).map((el) => el.dataset.layer);
      const label = squash.width !== "edge";
      expect([squash.width, at.includes("label"), at.includes("label-ring")]).toEqual([squash.width, label, label]);
    }
    show(null);
    expect(drawn(container).map((el) => el.dataset.layer)).toEqual(expect.arrayContaining(["label", "label-ring"]));
  });

  it("the arm, its shadow, the arm base, the lever and the light keep the same frame and position on every flip tick", () => {
    const { container, show } = flipping();
    const names = ["arm", "arm-shadow", "arm-shadow-ink", "arm-base", "cue-lever", "target-light"];
    const snap = () =>
      names.map((name) => [name, layer(container, name).getAttribute("style"), layer(container, name).className, shown(layer(container, name))]);
    show(null);
    const rest = snap();
    expect(prop(layer(container, "arm"), "--frame")).toBe(String(armFrameOf(armTuple("cued", null))));

    for (const squash of LOOKS) {
      show(squash, 1);
      expect([squash.width, squash.half, snap()]).toEqual([squash.width, squash.half, rest]);
    }
  });

  it("no run-time scale on a sprite: no transform, scale or zoom on any layer, and every sprite size is a whole number of art pixels", () => {
    const { container, show } = flipping();
    for (const squash of [...LOOKS, null]) {
      show(squash);
      for (const el of container.querySelectorAll<HTMLElement>("[data-layer]")) {
        expect([el.dataset.layer, el.getAttribute("style")]).toEqual([el.dataset.layer, expect.not.stringMatching(/scale|zoom|transform/i)]);
        if (prop(el, "--fw") !== "") {
          expect([el.dataset.layer, Number.isInteger(Number(prop(el, "--fw"))), Number.isInteger(Number(prop(el, "--fh")))]).toEqual([el.dataset.layer, true, true]);
        }
      }
    }
  });

  it("the platter mat is drawn under the record on every look of a flip, and at no other time", () => {
    const { container, show } = flipping();
    const mat = () => drawn(container).filter((el) => el.dataset.layer === "flip-mat");

    expect(mat()).toHaveLength(0);
    for (const squash of LOOKS) {
      show(squash);
      expect([squash.width, squash.lift, mat().length]).toEqual([squash.width, squash.lift, 1]);
    }
    show(null);
    expect(mat()).toHaveLength(0);

    // Not while the platter is empty and no trip runs either: the idle platter stays ink.
    const empty = flipping();
    empty.fake.frame.away = true;
    empty.show(null);
    expect(drawn(empty.container).filter((el) => el.dataset.layer === "flip-mat")).toHaveLength(0);
  });

  it("the platter mat is shade through the silhouette of the record: the flip sheet's 100 % frame as a mask, over the record's rectangle, seated", () => {
    const { container } = flipping();
    const mat = layer(container, "flip-mat");
    const art = sheet("flip");

    expect(prop(mat, "--frame")).toBe(String(flipShadowFrame(100)));
    expect([prop(mat, "--x"), prop(mat, "--y"), prop(mat, "--w"), prop(mat, "--h")]).toEqual(
      [layers.record.x, layers.record.y, layers.record.w, layers.record.h].map(String),
    );
    expect(prop(mat, "--count")).toBe(String(art.count));
    expect(mat.style.maskImage).toContain(art.url);
    expect(mat.className).toContain("scene__mat");
    // It does not rise with the record: it is the platter under it and its shadow.
    expect(mat.className).not.toContain("scene__disc");
    expect(mat.className).not.toContain("scene__flip-shadow");
    expect(mat.style.transform).toBe("");
  });

  it("the platter mat sits above the chassis and the bay and under the shadow, the body, the rings and the label, and the strobe and the arm stay above", () => {
    const { container } = flipping();
    const order = names(container);
    const at = (name: string) => order.indexOf(name);

    expect(at("flip-mat")).toBeGreaterThan(at("bay"));
    for (const above of ["flip-shadow", "record", "flip", "ring", "sheen", "flip-sheen", "label", "label-ring", "strobe", "arm"]) {
      expect(at("flip-mat"), above).toBeLessThan(at(above));
    }
    expect(at("chassis")).toBeLessThan(at("flip-mat"));
  });

  it("no mat under reduced motion, where no flip is ever drawn", () => {
    const scheduler = { now: () => 0, request: () => 0, cancel: () => undefined };
    const hook = renderHook(({ state }) => useMotion(state, { reducedMotion: true, scheduler }), {
      initialProps: { state: on(0) },
    });
    const view = scene(on(0), hook.result.current);
    hook.rerender({ state: on(1) });
    view.rerender(<SceneView state={on(1)} motion={hook.result.current} source={fakeSource} />);

    expect(drawn(view.container).filter((el) => el.dataset.layer === "flip-mat")).toHaveLength(0);
  });

  const label = (container: HTMLElement) => layer(container, "label");
  const ring = (container: HTMLElement) => layer(container, "label-ring");
  const clipId = (el: HTMLElement) => /^url\(#(.+)\)$/.exec(clipOf(el))?.[1];

  it("the label is never rasterised or downscaled: on every squash frame it is still the svg.center-label with the same shapes as at rest, and only its transform differs", () => {
    const { container, show } = flipping();
    show(null);
    const rest = label(container).innerHTML;
    expect(label(container).querySelector("svg.center-label")).not.toBeNull();

    for (const squash of LOOKS) {
      show(squash);
      const where = `${squash.width} ${squash.half} ${squash.lift}`;
      expect([where, label(container).innerHTML]).toEqual([where, rest]);
      expect([where, label(container).querySelectorAll("canvas, img, image, foreignObject").length]).toEqual([where, 0]);
      const svg = label(container).querySelector("svg.center-label")!;
      expect([where, svg.getAttribute("style"), svg.getAttribute("transform")]).toEqual([where, null, null]);
      expect([where, label(container).style.backgroundImage]).toEqual([where, ""]);
    }
  });

  it("the label's squash is a scaleX of its width equal to the body's, clipped by the squashed hole of the matching label-ring frame: the clip id and the ring's frame agree at 100, 70 and 35 percent", () => {
    const { container, show } = flipping();

    for (const [width, factor] of [
      [100, 1],
      [70, SQUASH_WIDTHS[0]!.factor],
      [35, SQUASH_WIDTHS[1]!.factor],
    ] as const) {
      show(look(width, "before", 2));
      const frame = Number(prop(ring(container), "--frame"));
      expect([width, prop(label(container), "--squash")]).toEqual([width, String(factor)]);
      expect([width, prop(label(container), "--squash")]).toEqual([width, String(labelFactor(width))]);
      expect([width, frame]).toEqual([width, labelRingFrame(width)]);
      expect([width, clipId(label(container))]).toEqual([width, LABEL_CLIP_IDS[frame]]);
      // The clip the id names is the hole of that frame of the ring, in the defs of the scene.
      const path = container.querySelector(`#${clipId(label(container))} path`);
      expect([width, path?.getAttribute("d")]).toEqual([width, labelClipPaths[frame]]);
      expect([width, prop(label(container), "--squash-shift")]).toEqual([width, String(labelShift(width))]);
    }
    // Three clips, three ids, in the defs.
    expect(LABEL_CLIP_IDS.map((id) => container.querySelector(`clipPath#${id}`) !== null)).toEqual([true, true, true]);
    expect(container.querySelector("#elepe-label-clip path")).toHaveAttribute("d", labelClipPath());
  });

  it("the label keeps the angle the platter stopped on while it squashes: --angle is unchanged through the flip", () => {
    const { container, fake, show } = flipping();
    fake.frame.labelAngle = 135;
    show(null);
    expect(prop(label(container), "--angle")).toBe("135deg");

    for (const squash of [...LOOKS, null]) {
      show(squash);
      expect([squash?.width, prop(label(container), "--angle")]).toEqual([squash?.width, "135deg"]);
    }
  });

  it("at rest and while playing the label is as it was: --squash 1, clip frame 0, the stepped angle unchanged", () => {
    const { container, fake, show } = flipping();
    fake.frame.labelAngle = 90;
    show(null);
    const atRest = () => [
      prop(label(container), "--squash"),
      prop(label(container), "--squash-shift"),
      prop(ring(container), "--frame"),
      clipId(label(container)),
      prop(label(container), "--angle"),
    ];
    expect(atRest()).toEqual(["1", "0", "0", "elepe-label-clip", "90deg"]);

    // Once a flip is over everything returns to it.
    show(look(35, "after", 2));
    expect(atRest()).not.toEqual(["1", "0", "0", "elepe-label-clip", "90deg"]);
    show(null);
    expect(atRest()).toEqual(["1", "0", "0", "elepe-label-clip", "90deg"]);
  });

  it("reduced motion: no squash is ever written", () => {
    const scheduler = { now: () => 0, request: () => 0, cancel: () => undefined };
    const hook = renderHook(({ state }) => useMotion(state, { reducedMotion: true, scheduler }), {
      initialProps: { state: on(0) },
    });
    const view = scene(on(0), hook.result.current);
    const root = view.container.firstElementChild as HTMLElement;
    const watcher = new MutationObserver(() => undefined);
    watcher.observe(root, { attributes: true, subtree: true, attributeFilter: ["data-squash", "style"] });
    watcher.takeRecords();

    hook.rerender({ state: on(1) });
    view.rerender(<SceneView state={on(1)} motion={hook.result.current} source={fakeSource} />);

    expect(root).not.toHaveAttribute("data-squash");
    expect(prop(label(view.container), "--squash")).toBe("1");
    expect(prop(ring(view.container), "--frame")).toBe("0");
    expect(clipId(label(view.container))).toBe("elepe-label-clip");
    expect(hook.result.current.frame.squash).toBeNull();
    // Nothing the scene wrote while the side changed carries a squash.
    const writes = watcher.takeRecords().filter((r) => r.attributeName === "data-squash");
    watcher.disconnect();
    expect(writes).toEqual([]);
  });
});

describe("SceneView hands the cover to the trip overlay and takes it back (R2-D2, 5.69k)", () => {
  const ORIGIN = { x: 45, y: 79, w: 110, h: 110 };
  const ticksOf = (trips: ReturnType<typeof loadTrip>) => trips;

  /** Writes each tick and tells whether the scene marks its bay's cover as drawn by the overlay. */
  function handed(trips: ReturnType<typeof loadTrip>, state = recordState({ phase: "cued", track: null, track_ms: null, side_ms: null })) {
    const fake = fakeMotion();
    const { container } = scene(state, fake.motion);
    const root = container.firstElementChild as HTMLElement;
    const marks = ticksOf(trips).map((tick) => {
      fake.frame.trip = tick;
      fake.emit();
      return root.hasAttribute("data-trip-cover");
    });
    return { fake, container, root, marks };
  }

  it("(R3-3) the bay layer draws no cover while the overlay draws it, and the overlay draws it on every tick of a load, the six dim-out ticks included: the bay's takes over on the resting frame, the same pixels", () => {
    const load = loadTrip(ORIGIN);
    const { marks, container, root, fake } = handed(load);

    expect(load.filter((tick) => tick.cover === null)).toHaveLength(0);
    expect(marks).toEqual(Array(47).fill(true));
    // The cover is still in the bay's layer all along (the real image, never the label), only not shown while the overlay has it.
    expect(layer(container, "bay").querySelector("img")).not.toBeNull();
    fake.frame.trip = null;
    fake.emit();
    expect(root).not.toHaveAttribute("data-trip-cover");
  });

  it("(R3-3) the reverse for an eject: the overlay draws the cover from its first tick, the bay's own under the same pixels", () => {
    const eject = ejectTrip(ORIGIN);
    const { marks } = handed(eject, recordState({ phase: "cued", track: null, track_ms: null, side_ms: null }));

    expect(marks).toEqual(Array(47).fill(true));
  });

  it("a disc change has the overlay draw the cover on all 60 ticks, and the bay's own cover shows again from the resting frame", () => {
    const { marks, fake, root } = handed(changeDiscTrip());
    expect(marks).toEqual(Array(60).fill(true));
    fake.frame.trip = null;
    fake.emit();
    expect(root).not.toHaveAttribute("data-trip-cover");
  });

  it("the sleeve in the bay is the real cover on the resting frame, not the label: the image is there and is not marked as drawn elsewhere once the trip lets go", () => {
    const { container, root, fake } = handed(loadTrip(ORIGIN));
    expect(root).toHaveAttribute("data-trip-cover");
    fake.frame.trip = null;
    fake.emit();

    expect(root).not.toHaveAttribute("data-trip-cover");
    expect(layer(container, "bay").querySelector("img")).toHaveAttribute("src", sides.image_url);
    expect(layer(container, "label").querySelector("img")).toBeNull();
  });

  it("writes the mark only when it changes, so a still frame touches nothing", () => {
    const fake = fakeMotion();
    const { container } = scene(recordState(), fake.motion);
    const root = container.firstElementChild as HTMLElement;
    fake.frame.trip = loadTrip(ORIGIN)[3]!;
    fake.emit();
    const watcher = new MutationObserver(() => undefined);
    watcher.observe(root, { attributes: true, attributeFilter: ["data-trip-cover"] });

    fake.emit();
    fake.emit();

    expect(watcher.takeRecords()).toHaveLength(0);
    watcher.disconnect();
  });
});

describe("SceneView while the trip's disc is away (R2-D2, R2-D3, 5.69m)", () => {
  const ORIGIN = { x: 45, y: 79, w: 110, h: 110 };
  const TRIPS = { load: loadTrip(ORIGIN), eject: ejectTrip(ORIGIN), "disc change": changeDiscTrip() };
  const cued = recordState({ phase: "cued", track: null, track_ms: null, side_ms: null });
  const SEATED = ["record", "ring", "sheen", "label", "label-ring"];

  const shown = (el: HTMLElement) => !HIDING.some((selector) => el.matches(selector));
  const drawn = (container: HTMLElement, ...named: string[]) =>
    [...container.querySelectorAll<HTMLElement>("[data-layer]")].filter(
      (el) => shown(el) && (named.length === 0 || named.includes(el.dataset.layer!)),
    );

  /** A scene on a record, shown each tick as the engine writes it: the record is off the platter exactly while the trip's disc is away. */
  function tripping(state: TurntableViewState = cued) {
    const fake = fakeMotion({ arm: armTuple("cued", null) });
    const view = scene(state, fake.motion);
    const show = (tick: ReturnType<typeof loadTrip>[number] | null) => {
      fake.frame.trip = tick;
      fake.frame.away = tick?.away ?? false;
      fake.emit();
    };
    return { ...view, fake, show };
  }

  it("the platter mat is drawn exactly while the disc is away and at no other time: every tick of a trip whose disc is away, and never at rest", () => {
    const { container, show } = tripping();
    let away = 0;
    let seated = 0;

    for (const [name, trip] of Object.entries(TRIPS)) {
      for (const [index, tick] of trip.entries()) {
        show(tick);
        expect(drawn(container, "flip-mat"), `${name} tick ${index}`).toHaveLength(tick.away ? 1 : 0);
        if (tick.away) away += 1;
        else seated += 1;
      }
    }
    // A load and an eject have six seated ticks (the dither's), a disc change six at each end.
    expect([away, seated]).toEqual([41 + 41 + 48, 6 + 6 + 12]);

    show(null);
    expect(drawn(container, "flip-mat")).toHaveLength(0);
  });

  it("the mat is never drawn at rest on an empty platter, which stays ink: no trip, the record off the platter because none is on it", () => {
    const fake = fakeMotion({ away: true });
    const { container } = scene(idleState, fake.motion);

    expect(drawn(container, "flip-mat")).toHaveLength(0);
    expect(container.firstElementChild).not.toHaveAttribute("data-trip-away");
  });

  it("the mat is the record's silhouette in shade, seated, under the disc and its shadow: the flip's mat, unchanged, on a trip tick", () => {
    const { container, show } = tripping();
    show(TRIPS.load[14]!);
    const mat = layer(container, "flip-mat");

    expect(prop(mat, "--frame")).toBe(String(flipShadowFrame(100)));
    expect([prop(mat, "--x"), prop(mat, "--y"), prop(mat, "--w"), prop(mat, "--h")]).toEqual(
      [layers.record.x, layers.record.y, layers.record.w, layers.record.h].map(String),
    );
    expect(mat.className).toContain("scene__mat");
    expect(mat.className).not.toContain("scene__disc");
    // It is the platter under everything the scene draws: the strobe band and the arm stay above it.
    const order = names(container);
    for (const above of ["strobe", "arm"]) expect(order.indexOf("flip-mat")).toBeLessThan(order.indexOf(above));
  });

  it("the seated record, its rings, its sheen and its label are hidden while the disc is away and drawn from the first tick after the landing", () => {
    const { container, show } = tripping();
    const load = TRIPS.load;
    const names = (tick: (typeof load)[number]) => {
      show(tick);
      return drawn(container, ...SEATED).map((el) => el.dataset.layer);
    };

    for (const tick of load.slice(0, 41)) expect(names(tick)).toEqual([]);
    for (const tick of load.slice(41)) expect(new Set(names(tick))).toEqual(new Set(SEATED));
    // The eject is the reverse: seated for its two dim-in ticks, away from the lift to the last tick.
    for (const [index, tick] of TRIPS.eject.entries()) expect([index, names(tick).length > 0]).toEqual([index, index < 6]);
    // A disc change hides them for the 48 ticks of the flight, between its two dims.
    for (const [index, tick] of TRIPS["disc change"].entries()) expect([index, names(tick).length > 0]).toEqual([index, index < 6 || index >= 54]);
  });

  it("the arm, its shadow, the arm base, the lever and the light keep the same frame and position on every tick of a load, an eject and a disc change", () => {
    const { container, show } = tripping();
    const KEPT = ["arm", "arm-shadow", "arm-shadow-ink", "arm-base", "cue-lever", "target-light"];
    const snap = () => KEPT.map((name) => [name, vars(layer(container, name)), layer(container, name).getAttribute("style")]);
    show(null);
    const rest = snap();

    for (const [name, trip] of Object.entries(TRIPS)) {
      for (const [index, tick] of trip.entries()) {
        show(tick);
        expect(snap(), `${name} tick ${index}`).toEqual(rest);
      }
    }
    expect(rest).toHaveLength(KEPT.length);
  });

  it("the strobe band stays drawn on every tick of a trip, over the mat", () => {
    const { container, show } = tripping();
    for (const [name, trip] of Object.entries(TRIPS)) {
      for (const [index, tick] of trip.entries()) {
        show(tick);
        expect(drawn(container, "strobe"), `${name} tick ${index}`).toHaveLength(1);
      }
    }
  });

  it("writes the mark only when it changes, so a still frame touches nothing", () => {
    const { container, show, fake } = tripping();
    show(TRIPS.load[3]!);
    const root = container.firstElementChild as HTMLElement;
    expect(root).toHaveAttribute("data-trip-away");
    const watcher = new MutationObserver(() => undefined);
    watcher.observe(root, { attributes: true, attributeFilter: ["data-trip-away"] });

    fake.emit();
    fake.emit();
    expect(watcher.takeRecords()).toHaveLength(0);

    show(TRIPS.load[41]!);
    expect(root).not.toHaveAttribute("data-trip-away");
    watcher.disconnect();
  });
});

describe("SceneView clips the label of a disc in flight and shows the seated rings only after the landing (R2-D2, R2-D3, 5.69n)", () => {
  const ORIGIN = { x: 45, y: 79, w: 110, h: 110 };
  const shown = (el: HTMLElement) => !HIDING.some((selector) => el.matches(selector));
  const drawn = (container: HTMLElement, ...named: string[]) =>
    [...container.querySelectorAll<HTMLElement>("[data-layer]")].filter((el) => shown(el) && named.includes(el.dataset.layer!));

  it("defines the clip of each flight size beside the flip's three, one id per size, each the interior of its size's ring, in fractions of the ring's box", () => {
    const { container } = scene(recordState(), fakeMotion().motion);

    expect(SIZE_CLIP_IDS).toHaveLength(12);
    for (const [index, id] of SIZE_CLIP_IDS.entries()) {
      const clip = container.querySelector(`clipPath[id="${id}"]`);
      expect(clip, id).not.toBeNull();
      expect(clip!.getAttribute("clipPathUnits"), id).toBe("objectBoundingBox");
      expect(clip!.querySelector("path")!.getAttribute("d"), id).toBe(sizeClipPaths[index]);
    }
    for (const id of LABEL_CLIP_IDS) expect(container.querySelector(`clipPath[id="${id}"]`), id).not.toBeNull();
    expect(container.querySelectorAll("clipPath")).toHaveLength(2 + LABEL_CLIP_IDS.length + SIZE_CLIP_IDS.length);
  });

  describe("a disc change from side A to side C", () => {
    const shaped = {
      ...fourSides,
      sides: fourSides.sides.map((side, index) =>
        index === 2 ? { ...side, tracks: [1, 2, 3, 4].map((n) => ({ title: `t${n}`, duration_ms: 150_000 })) } : side,
      ),
    };
    const on = (side: number): TurntableViewState => ({
      kind: "record",
      snapshot: snapshot({ phase: "cued", side, track: null, track_ms: null, side_ms: null }),
      at: 0,
      sides: shaped,
      notice: null,
    });
    const frames = (container: HTMLElement, name: string) => drawn(container, name).map((el) => Number(prop(el, "--frame")));
    const radiiA = ringRadii(shaped.sides[0]!.tracks.map((track) => track.duration_ms));
    const radiiC = ringRadii([150_000, 150_000, 150_000, 150_000]);

    it("the rings are the seated record's: the leaving side's until the lift, none on any tick from the lift to the landing, and from there the new side's own ringRadii, never side A's reused", () => {
      const fake = fakeMotion({ arm: armTuple("cued", null) });
      const view = scene(on(0), fake.motion);
      view.rerender(<SceneView state={on(2)} motion={fake.motion} source={fakeSource} />);
      const trip = changeDiscTrip();
      expect(trip).toHaveLength(60);
      expect(radiiA).not.toEqual(radiiC);

      // The arm goes back with the record still seated: the side that leaves keeps its rings, the new side's wait.
      fake.frame.outgoing = true;
      fake.emit();
      expect(frames(view.container, "ring-outgoing")).toEqual(radiiA.map(ringFrame));
      expect(drawn(view.container, "ring")).toHaveLength(0);

      for (const [index, tick] of trip.entries()) {
        fake.frame.trip = tick;
        fake.frame.away = tick.away;
        fake.frame.outgoing = index < 30;
        fake.emit();
        expect(frames(view.container, "ring-outgoing"), `tick ${index}`).toEqual(index < 6 ? radiiA.map(ringFrame) : []);
        expect(frames(view.container, "ring"), `tick ${index}`).toEqual(index >= 54 ? radiiC.map(ringFrame) : []);
        expect(drawn(view.container, "ring-squash", "ring-squash-outgoing"), `tick ${index}`).toHaveLength(0);
      }

      // The resting frame: the trip is over and the new side's rings, its own, show.
      fake.frame.trip = null;
      fake.frame.away = false;
      fake.frame.outgoing = false;
      fake.emit();
      expect(frames(view.container, "ring")).toEqual(radiiC.map(ringFrame));
      expect(drawn(view.container, "ring-outgoing")).toHaveLength(0);
    });
  });

  it("at rest and while playing the scene's label is as it was: the stepped angle, the clip of frame 0 and no squash, before and after a trip", () => {
    const fake = fakeMotion({ labelAngle: 30, arm: armTuple("cued", null) });
    const { container } = scene(recordState({ phase: "cued", track: null, track_ms: null, side_ms: null }), fake.motion);
    const label = layer(container, "label");
    const read = () => [prop(label, "--angle"), clipOf(label), prop(label, "--squash"), prop(label, "--squash-shift"), prop(layer(container, "label-ring"), "--frame")];
    const rest = read();
    expect(rest).toEqual(["30deg", `url(#${LABEL_CLIP_IDS[0]})`, "1", "0", "0"]);

    for (const tick of [...loadTrip(ORIGIN), ...ejectTrip(ORIGIN), ...changeDiscTrip()]) {
      fake.frame.trip = tick;
      fake.frame.away = tick.away;
      fake.emit();
      expect(read()).toEqual(rest);
    }
  });
});

describe("SceneView draws the spindle as its own fixed layer under the record (R3-2, 5.72b)", () => {
  const ORIGIN = { x: 45, y: 79, w: 110, h: 110 };
  const cued = recordState({ phase: "cued", track: null, track_ms: null, side_ms: null });
  const spindleOf = (container: HTMLElement) => layer(container, "spindle");
  /** Everything of the layer that could change: its markup, so its attributes, classes and styles. */
  const markup = (container: HTMLElement) => spindleOf(container).outerHTML;

  it("is the `spindle` sprite at (76, 130), 5 x 5, after the flip shadow and before the record and everything above it", () => {
    const { container } = scene(cued, fakeMotion().motion);
    const el = spindleOf(container);
    expect(el.className).toContain("scene__sprite");
    expect(el.style.backgroundImage).toContain(sheet("spindle").url);
    expect(sheet("spindle")).toMatchObject({ frame: { w: 5, h: 5 }, count: 1 });
    expect(vars(el)).toMatchObject({ "--x": "76", "--y": "130", "--w": "5", "--h": "5" });
    const order = names(container);
    expect(order.indexOf("spindle")).toBe(order.indexOf("flip-shadow") + 1);
    expect(order.indexOf("spindle")).toBe(order.indexOf("record") - 1);
    for (const above of ["flip", "ring", "sheen", "strobe", "label", "label-ring", "arm"]) {
      expect(order.indexOf("spindle"), above).toBeLessThan(order.indexOf(above));
    }
  });

  it("is not a disc layer: no scene__disc class, no --lift, and so nothing that raises, hides or squashes it", () => {
    const { container } = scene(cued, fakeMotion().motion);
    const el = spindleOf(container);
    for (const name of ["scene__disc", "scene__flat", "scene__sqe", "scene__sqs", "scene__no-edge", "scene__over", "scene__flip-shadow"]) {
      expect(el.className, name).not.toContain(name);
    }
    expect(el.style.getPropertyValue("--lift")).toBe("");
    expect(el.style.transform).toBe("");
    expect(el.hasAttribute("hidden")).toBe(false);
  });

  it("never changes on any tick of a load, an eject and a disc change, nor on any look of a flip, nor while it plays", () => {
    const fake = fakeMotion({ arm: armTuple("cued", null) });
    const { container } = scene(cued, fake.motion);
    const rest = markup(container);
    const looks: Squash[] = [
      { width: 100, half: "before", lift: 1 },
      { width: 70, half: "before", lift: 2 },
      { width: 35, half: "before", lift: 2 },
      { width: "edge", half: "before", lift: 2 },
      { width: 35, half: "after", lift: 2 },
      { width: 70, half: "after", lift: 2 },
      { width: 100, half: "after", lift: 1 },
    ];
    for (const [name, trip] of [["load", loadTrip(ORIGIN)], ["eject", ejectTrip(ORIGIN)], ["disc change", changeDiscTrip()]] as const) {
      for (const [index, tick] of trip.entries()) {
        fake.frame.trip = tick;
        fake.frame.away = tick.away;
        fake.emit();
        expect(markup(container), `${name} tick ${index}`).toBe(rest);
      }
    }
    fake.frame.trip = null;
    fake.frame.away = false;
    for (const squash of looks) {
      fake.frame.squash = squash;
      fake.emit();
      expect(markup(container), `flip ${squash.width} ${squash.half}`).toBe(rest);
    }
    fake.frame.squash = null;
    fake.frame.labelAngle = 135;
    fake.frame.arm = armTuple("playing", 5);
    fake.emit();
    expect(markup(container)).toBe(rest);
    // The platter's turn and the record's own state never reach it: it is drawn with nothing but its box and frame.
    expect(spindleOf(container).getAttributeNames().sort()).toEqual(["class", "data-layer", "style"]);
  });

  it("shows the same pixels on the empty platter and under the seated record: the layer is the same with and without a record", () => {
    const empty = scene(idleState, fakeMotion().motion);
    const withoutRecord = markup(empty.container);
    cleanup();
    const seated = scene(cued, fakeMotion().motion);
    expect(markup(seated.container)).toBe(withoutRecord);
  });

  it("is hidden by nothing the seated record is hidden by: an empty platter and a record that is away both draw it", () => {
    const fake = fakeMotion({ away: true });
    const { container } = scene(idleState, fake.motion);
    expect(HIDING.some((selector) => spindleOf(container).matches(selector))).toBe(false);
    expect(container.firstElementChild).toHaveAttribute("data-away");
  });

  it("cuts the hole in every clip with the even-odd rule: the label clips of the three frames and of the twelve sizes", () => {
    const { container } = scene(cued, fakeMotion().motion);
    for (const id of [...LABEL_CLIP_IDS, ...SIZE_CLIP_IDS]) {
      expect(container.querySelector(`clipPath[id="${id}"] path`), id).toHaveAttribute("clip-rule", "evenodd");
    }
  });
});

describe("SceneView after the old slide is retired (R2-D2, R2-D3, 5.69o)", () => {
  const ORIGIN = { x: 45, y: 79, w: 110, h: 110 };
  const looks: Squash[] = [
    { width: 100, half: "before", lift: 1 },
    { width: 70, half: "before", lift: 2 },
    { width: "edge", half: "before", lift: 2 },
    { width: 70, half: "after", lift: 2 },
    { width: 100, half: "after", lift: 1 },
  ];

  it("no layer carries --dx, --dy or data-slide at rest, on any tick of a trip or on any look of a flip, and the flip's lift still reaches the root", () => {
    const fake = fakeMotion({ arm: armTuple("cued", null) });
    const { container } = scene(recordState({ phase: "cued", track: null, track_ms: null, side_ms: null }), fake.motion);
    const root = container.firstElementChild as HTMLElement;
    const clean = (at: string) => {
      expect(root.hasAttribute("data-slide"), at).toBe(false);
      for (const el of [root, ...container.querySelectorAll<HTMLElement>("[data-layer]")]) {
        expect(el.getAttribute("style") ?? "", at).not.toMatch(/--dx|--dy/);
      }
    };
    clean("rest");

    for (const [name, trip] of [["load", loadTrip(ORIGIN)], ["eject", ejectTrip(ORIGIN)], ["disc change", changeDiscTrip()]] as const) {
      for (const [index, tick] of trip.entries()) {
        fake.frame.trip = tick;
        fake.frame.away = tick.away;
        fake.emit();
        clean(`${name} tick ${index}`);
      }
    }
    fake.frame.trip = null;
    fake.frame.away = false;
    for (const squash of looks) {
      fake.frame.squash = squash;
      fake.emit();
      clean(`flip ${squash.width} ${squash.half}`);
      expect(prop(root, "--lift")).toBe(String(squash.lift));
    }
  });

  it("the seated record's layers are hidden by data-away alone: the frame's trip does not hide them and does not show them", () => {
    const fake = fakeMotion({ arm: armTuple("cued", null) });
    const { container } = scene(recordState({ phase: "cued", track: null, track_ms: null, side_ms: null }), fake.motion);
    const seated = () =>
      [...container.querySelectorAll<HTMLElement>("[data-layer]")].filter(
        (el) => ["record", "ring", "sheen", "label", "label-ring"].includes(el.dataset.layer!) && !HIDING.some((selector) => el.matches(selector)),
      ).length;
    expect(seated()).toBeGreaterThan(0);

    // A trip tick whose disc is away, with the frame not saying the platter is empty, hides nothing: the record is away only when the frame says so.
    fake.frame.trip = loadTrip(ORIGIN)[3]!;
    fake.frame.away = false;
    fake.emit();
    expect(seated()).toBeGreaterThan(0);

    // And a frame that says so with no trip at all (the idle platter, an arm's swing back for another record) hides them.
    fake.frame.trip = null;
    fake.frame.away = true;
    fake.emit();
    expect(seated()).toBe(0);
  });
});

describe("SceneView's bay cover falls back on the shelf's cover (R3-5)", () => {
  const SHELF = "https://i.scdn.co/image/from-the-shelf";
  const unknown = { ...(recordState() as RecordState), sides: null };

  it("with the sides unknown the bay holds the shelf's cover of the album on the platter", () => {
    const { motion } = fakeMotion();
    const { container } = render(<SceneView state={unknown} motion={motion} source={fakeSource} coverOf={(id) => (id === "a1" ? SHELF : null)} />);

    expect(layer(container, "bay").querySelector("img")).toHaveAttribute("src", SHELF);
  });

  it("uses the sides' cover when they are there: sides?.image_url ?? coverOf(id)", () => {
    const { motion } = fakeMotion();
    const { container } = render(<SceneView state={recordState()} motion={motion} source={fakeSource} coverOf={() => SHELF} />);

    expect(layer(container, "bay").querySelector("img")).toHaveAttribute("src", sides.image_url);
  });

  it("has no cover with neither, and none for an empty platter", () => {
    const { motion } = fakeMotion();
    const { container, rerender } = render(<SceneView state={unknown} motion={motion} source={fakeSource} coverOf={() => null} />);
    expect(layer(container, "bay").querySelector("img")).toBeNull();

    rerender(<SceneView state={idleState} motion={motion} source={fakeSource} coverOf={() => SHELF} />);
    expect(layer(container, "bay").querySelector("img")).toBeNull();
  });
});
