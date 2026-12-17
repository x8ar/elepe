import { useLayoutEffect, useRef } from "react";

import type { PaletteSource } from "../label/coverPalette";
import {
  SQUASH_STEPS,
  flipBodyFrame,
  flipShadowFrame,
  flipSheenFrame,
  labelFactor,
  labelRingFrame,
  labelShift,
  squashIndex,
} from "../motion/flipFrames";
import { armFrame as armFrameOf, shadowFrame } from "../motion/frames";
import type { Motion, MotionFrame } from "../motion/useMotion";
import type { TurntableViewState } from "../turntableState";
import type { RecordState } from "../useShownRecord";
import { CenterLabel } from "./CenterLabel";
import { Layer } from "./Layer";
import { anchors, ART_SIZE, bayCover, layers } from "./layout";
import { LABEL_CLIP_IDS, SIZE_CLIP_IDS, labelClipPaths, sizeClipPaths } from "./labelClip";
import { RingsLayer } from "./RingsLayer";
import { inkShadowClipPath, SHADOW_BOX, shadowClipPath } from "./shadowClip";
import { sheet } from "./sprites";
import { useSideRecord } from "./useSideRecord";
import { useSideRings } from "./useSideRings";
import "./scene.css";

export interface SceneViewProps {
  state: TurntableViewState;
  /** The frame the scene draws; written by `useMotion` without rendering again. */
  motion: Motion;
  /** Replaces the app's cover palette source (tests). */
  source?: PaletteSource;
  /**
   * A panel covers the arm's area (the shelf or the history, or the back of the
   * sleeve at rest): the arm, its shadow and the arm base are not drawn, so none
   * of their rows shows above the panel's top edge.
   */
  covered?: boolean;
  /** The sleeve is out of the bay, pull-out and put-back included: the bay shows no cover (G3 P4). */
  bayEmpty?: boolean;
  /**
   * The record the scene draws (`useShownRecord`): the one on the platter and, through an eject, the one that has just
   * left, whose label, rings and cover are drawn until the trip's disc is away (G3 5.61d). Without it, the state's own.
   */
  shown?: RecordState | null;
  /**
   * The cover the shelf holds for an album: the bay's cover is `sides?.image_url ?? coverOf(id)`, so it is there
   * before the record's sides are known (R3-5).
   */
  coverOf?: (albumId: string) => string | null;
}

const CLIP_ID = "elepe-shadow-clip";
const CLIP_PATH = shadowClipPath();
const INK_CLIP_ID = "elepe-shadow-ink-clip";
const INK_CLIP_PATH = inkShadowClipPath();

/** The spindle: its 5 x 5 frame anchored on the platter's middle pixel (`anchors.spindle`), at (76, 130). */
const spindleSheet = sheet("spindle");
const spindleRect = {
  x: anchors.spindle.x - spindleSheet.anchor.x,
  y: anchors.spindle.y - spindleSheet.anchor.y,
  w: spindleSheet.frame.w,
  h: spindleSheet.frame.h,
};

/** The arm frame anchored on the arm pivot. */
const armFrame = sheet("arm").frame;
const shadowFrameSize = sheet("arm-shadow").frame;
const armRect = {
  x: anchors.armPivot.x - sheet("arm").anchor.x,
  y: anchors.armPivot.y - sheet("arm").anchor.y,
  w: armFrame.w,
  h: armFrame.h,
};

/** Writes a custom property only when its value changes, so a still layer is never touched. */
function setVar(el: HTMLElement, name: string, value: string | number) {
  const text = String(value);
  if (el.style.getPropertyValue(name) !== text) el.style.setProperty(name, text);
}

function setAttr(el: HTMLElement, name: string, value: string | null) {
  if (el.getAttribute(name) === value) return;
  if (value === null) el.removeAttribute(name);
  else el.setAttribute(name, value);
}

/** The animated layers, looked up once. */
function findTargets(root: HTMLElement) {
  const find = (name: string) => root.querySelector<HTMLElement>(`[data-layer="${name}"]`)!;
  const shadow = find("arm-shadow");
  return {
    root,
    arm: find("arm"),
    shadow,
    shadowSprite: shadow.firstElementChild as HTMLElement,
    inkSprite: find("arm-shadow-ink").firstElementChild as HTMLElement,
    lever: find("cue-lever"),
    light: find("target-light"),
    strobe: find("strobe"),
    sheen: find("sheen"),
    label: find("label"),
    flip: find("flip"),
    flipShadow: find("flip-shadow"),
    flipSheen: find("flip-sheen"),
    labelRing: find("label-ring"),
  };
}
type Targets = ReturnType<typeof findTargets>;

/** Draws one motion frame onto the layers. */
function applyFrame(t: Targets, frame: MotionFrame) {
  const { arm } = frame;
  setVar(t.arm, "--frame", armFrameOf(arm));
  // The shadow is the B2 frame of the same pose with no offset of its own, except while it floats
  // (R2-D6) or the arm is lifted (R2-D12), when it is another frame of the same sheet: it is never
  // translated and only `--frame` is written. The shade one (off the platter) and the ink one (on it)
  // show the same frame.
  const shadowAt = shadowFrame(arm, frame.shadowLift);
  setVar(t.shadowSprite, "--frame", shadowAt);
  setVar(t.inkSprite, "--frame", shadowAt);
  setVar(t.lever, "--frame", arm.lever === "up" ? 1 : 0);
  setVar(t.light, "--frame", arm.light === "on" ? 1 : 0);
  setVar(t.strobe, "--frame", frame.strobe);
  setVar(t.sheen, "--frame", frame.sheen);
  setVar(t.label, "--angle", `${Number(frame.labelAngle.toFixed(2))}deg`);

  // The record is off the platter (none on it, or a trip's disc is away): the seated record's layers are not drawn.
  setAttr(t.root, "data-away", frame.away ? "" : null);
  setAttr(t.root, "data-outgoing", frame.outgoing ? "" : null);
  // While the trip overlay draws the moving cover the bay's own is not shown (it shows again as the cover leaves the overlay).
  setAttr(t.root, "data-trip-cover", frame.trip?.cover != null ? "" : null);
  // The platter mat is the trip's alone: it shows while the trip's disc is off the platter, never on the idle platter, which stays `ink`.
  setAttr(t.root, "data-trip-away", frame.trip?.away ? "" : null);
  applySquash(t, frame);
}

/**
 * The squashed, raised record of a same-disc flip (R2-D8): the width on the root (`data-squash`, which
 * the stylesheet reads to show the squashed art and hide the full-width art), how far the disc layers
 * are raised and the shadow is lowered (whole art pixels, the same number: the prototype's shadow is as
 * far below the seated record as the sprite is above it), and the frame each squash-only layer shows.
 * Nothing is scaled: every frame is a frame of a sheet and every offset is a whole art pixel.
 */
function applySquash(t: Targets, frame: MotionFrame) {
  const { squash } = frame;
  setAttr(t.root, "data-squash", squash === null ? null : String(squash.width));
  setVar(t.root, "--lift", squash?.lift ?? 0);
  setVar(t.root, "--shadow", squash?.lift ?? 0);
  applyLabel(t, squash);
  if (squash === null) return;
  setVar(t.flipShadow, "--frame", flipShadowFrame(squash.width));
  if (squash.width === 100) return;
  setVar(t.flip, "--frame", flipBodyFrame(squash.width));
  // The sheen frame in effect, squashed: the `sheen` layer is hidden at 70 % and 35 % and this stands in for it.
  if (squash.width !== "edge") setVar(t.flipSheen, "--frame", flipSheenFrame(squash.width, frame.sheen));
}

/**
 * The vector label under a squash (R2-D8): the one layer scaled at run time, by the body's own factor, about its
 * middle and moved to the middle of the squashed hole (`labelShift`). It is clipped by the hole of the label-ring
 * frame drawn over it, so the clip id and the ring's frame always agree. On the edge the label and its ring are
 * hidden by the stylesheet and nothing is written. The angle is the platter's and is never touched here.
 */
function applyLabel(t: Targets, squash: MotionFrame["squash"]) {
  const width = squash === null ? 100 : squash.width;
  if (width === "edge") return;
  const frame = labelRingFrame(width);
  setVar(t.label, "--squash", labelFactor(width));
  setVar(t.label, "--squash-shift", labelShift(width));
  setVar(t.labelRing, "--frame", frame);
  const clip = `url(#${LABEL_CLIP_IDS[frame]})`;
  if (t.label.style.clipPath !== clip) t.label.style.clipPath = clip;
}

/**
 * The device art: every sprite layer, back to front, in whole art pixels from
 * `layout.json`. It is decorative (hidden from assistive technology, nothing
 * focusable); the turntable's real state is in the views beside it. The
 * Drop/Lift key is not drawn here: it is a real button in the turntable view
 * (G3 D1), and the speed plate's face is part of the chassis sheet. What moves
 * (arm, shadow, lever, light, strobe, sheen, label angle, whether the record
 * is away, and its squash) is written onto the layers straight from `motion.frame`, so a
 * frame costs no render. The layers above the keys that carry text, the
 * display and the top bar come with the device frame.
 */
export function SceneView({
  state,
  motion,
  source,
  covered = false,
  bayEmpty = false,
  shown,
  coverOf,
}: SceneViewProps) {
  const root = useRef<HTMLDivElement>(null);
  const record = shown === undefined ? (state.kind === "record" ? state : null) : shown;
  const albumId = record?.snapshot.album_id ?? null;
  const imageUrl = record === null ? null : (record.sides?.image_url ?? coverOf?.(record.snapshot.album_id ?? "") ?? null);
  // The rings of the side on show, and of the side before it, kept for a side change: the motion tells when they go.
  const { radii, before } = useSideRings(record);
  // The record of the side on show, and of the side before it: a disc change has the state on the new side from its first tick (R4-7).
  const labels = useSideRecord(record);

  const { frame, subscribe } = motion;
  useLayoutEffect(() => {
    if (!root.current) return;
    const targets = findTargets(root.current);
    applyFrame(targets, frame);
    return subscribe(() => applyFrame(targets, frame));
  }, [frame, subscribe]);

  const away = covered ? ({ visibility: "hidden" } as const) : undefined;

  return (
    <div
      ref={root}
      className="scene"
      aria-hidden="true"
      style={{ "--art-w": ART_SIZE.width, "--art-h": ART_SIZE.height } as React.CSSProperties}
    >
      <svg className="scene__defs" width="0" height="0" focusable="false">
        <defs>
          <clipPath id={CLIP_ID} clipPathUnits="objectBoundingBox">
            <path d={CLIP_PATH} clipRule="evenodd" />
          </clipPath>
          <clipPath id={INK_CLIP_ID} clipPathUnits="objectBoundingBox">
            <path d={INK_CLIP_PATH} clipRule="evenodd" />
          </clipPath>
          {labelClipPaths.map((path, frame) => (
            <clipPath key={LABEL_CLIP_IDS[frame]} id={LABEL_CLIP_IDS[frame]} clipPathUnits="objectBoundingBox">
              <path d={path} clipRule="evenodd" />
            </clipPath>
          ))}
          {/* The label of a disc in flight is drawn by the trip overlay and clipped by one of these, one per size (R2-D2, R2-D3). */}
          {sizeClipPaths.map((path, index) => (
            <clipPath key={SIZE_CLIP_IDS[index]} id={SIZE_CLIP_IDS[index]} clipPathUnits="objectBoundingBox">
              <path d={path} clipRule="evenodd" />
            </clipPath>
          ))}
        </defs>
      </svg>
      <Layer layer="chassis" sheet="chassis" rect={layers.chassis} frame={0} />
      <Layer layer="bay" rect={bayCover} className="scene__bay">
        {imageUrl !== null && !bayEmpty && <img className="scene__cover" src={imageUrl} alt="" />}
      </Layer>
      <Layer layer="flip-mat" sheet="flip" mask rect={layers.record} frame={flipShadowFrame(100)} className="scene__mat" />
      <Layer layer="flip-shadow" sheet="flip" rect={layers.record} className="scene__flip-shadow" />
      {/* The spindle is a fixed part of the platter (R3-2): under every record, never moved, raised, squashed or hidden. The hole in each label's clip shows it. */}
      <Layer layer="spindle" sheet="spindle" rect={spindleRect} frame={0} />
      <Layer layer="record" sheet="record" rect={layers.record} frame={0} className="scene__disc scene__flat" />
      <Layer layer="flip" sheet="flip" rect={layers.record} className="scene__disc scene__sqe" />
      <RingsLayer radii={radii} />
      {SQUASH_STEPS.map((width) => (
        <RingsLayer key={width} radii={radii} squash={squashIndex(width)} />
      ))}
      {before !== radii && <RingsLayer radii={before} outgoing />}
      {before !== radii &&
        SQUASH_STEPS.map((width) => <RingsLayer key={width} radii={before} outgoing squash={squashIndex(width)} />)}
      <Layer layer="sheen" sheet="sheen" rect={layers.record} className="scene__disc scene__flat" />
      <Layer layer="flip-sheen" sheet="flip" rect={layers.record} className="scene__disc scene__sqs" />
      <Layer layer="strobe" sheet="strobe" rect={layers.platter} />
      <Layer
        layer="label"
        rect={layers.label}
        className="scene__disc scene__no-edge scene__label"
        style={{ clipPath: `url(#${LABEL_CLIP_IDS[0]})` }}
      >
        {/* The record that leaves keeps its label until the motion says it has gone (the stylesheet shows one of the two, as it does the rings). */}
        {albumId !== null && labels.before !== labels.record && (
          <CenterLabel albumId={albumId} imageUrl={imageUrl} source={source} record={labels.before} outgoing />
        )}
        {albumId !== null && <CenterLabel albumId={albumId} imageUrl={imageUrl} source={source} record={labels.record} />}
      </Layer>
      <Layer layer="label-ring" sheet="label-ring" rect={layers.label} frame={0} className="scene__disc scene__no-edge" />
      <Layer layer="arm-base" sheet="arm-base" rect={layers.armBase} frame={0} className="scene__over" style={away} />
      <Layer layer="cue-lever" sheet="cue-lever" rect={layers.cueLever} className="scene__over" />
      <Layer
        layer="arm-shadow"
        rect={SHADOW_BOX}
        className="scene__shadow scene__over"
        style={{ clipPath: `url(#${CLIP_ID})`, ...away }}
      >
        <Layer sheet="arm-shadow" rect={{ x: 0, y: 0, ...shadowFrameSize }} />
      </Layer>
      <Layer
        layer="arm-shadow-ink"
        rect={SHADOW_BOX}
        className="scene__shadow scene__over"
        style={{ clipPath: `url(#${INK_CLIP_ID})`, ...away }}
      >
        <Layer sheet="arm-shadow" mask rect={{ x: 0, y: 0, ...shadowFrameSize }} />
      </Layer>
      <Layer layer="arm" sheet="arm" rect={armRect} className="scene__over" style={away} />
      <Layer layer="target-light" sheet="target-light" rect={layers.targetLight} className="scene__over" />
    </div>
  );
}
