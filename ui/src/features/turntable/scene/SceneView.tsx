import { useLayoutEffect, useMemo, useRef, useState } from "react";

import type { PaletteSource } from "../label/coverPalette";
import { armFrame as armFrameOf, shadowFrame } from "../motion/frames";
import { ringRadii } from "../motion/rings";
import type { Motion, MotionFrame } from "../motion/useMotion";
import { currentSide, type TurntableViewState } from "../turntableState";
import { CenterLabel } from "./CenterLabel";
import { Layer } from "./Layer";
import { anchors, ART_SIZE, bayCover, layers } from "./layout";
import { labelClipPath } from "./labelClip";
import { RingsLayer } from "./RingsLayer";
import { inkShadowClipPath, SHADOW_BOX, shadowClipPath } from "./shadowClip";
import { sheet } from "./sprites";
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
   * The record is sliding out after an eject, so the state is already empty: the scene keeps
   * drawing that record, its label, its rings and its cover, until the slide is over (G3 5.61d).
   */
  ejecting?: boolean;
}

const CLIP_ID = "elepe-shadow-clip";
const CLIP_PATH = shadowClipPath();
const INK_CLIP_ID = "elepe-shadow-ink-clip";
const INK_CLIP_PATH = inkShadowClipPath();
const LABEL_CLIP_ID = "elepe-label-clip";
const LABEL_CLIP_PATH = labelClipPath();

/** Where the record travels when it is loaded or ejected: from the platter to the bay, in art pixels. */
const SLIDE = {
  x: Math.round(layers.bay.x + layers.bay.w / 2 - (layers.record.x + layers.record.w / 2)),
  y: Math.round(layers.bay.y + layers.bay.h / 2 - (layers.record.y + layers.record.h / 2)),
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

  setAttr(t.root, "data-slide", frame.slide <= 0 ? "seated" : frame.slide >= 1 ? "out" : "moving");
  setAttr(t.root, "data-outgoing", frame.outgoing ? "" : null);
  setVar(t.root, "--dx", Math.round(frame.slide * SLIDE.x));
  setVar(t.root, "--dy", Math.round(frame.slide * SLIDE.y));
  setAttr(t.root, "data-flip", frame.flip === null ? null : "");
  if (frame.flip !== null) setVar(t.flip, "--frame", frame.flip);
}

/**
 * The device art: every sprite layer, back to front, in whole art pixels from
 * `layout.json`. It is decorative (hidden from assistive technology, nothing
 * focusable); the turntable's real state is in the views beside it. The
 * Drop/Lift key is not drawn here: it is a real button in the turntable view
 * (G3 D1), and the speed plate's face is part of the chassis sheet. What moves
 * (arm, shadow, lever, light, strobe, sheen, label angle, the record's slide
 * and flip) is written onto the layers straight from `motion.frame`, so a
 * frame costs no render. The layers above the keys that carry text, the
 * display and the top bar come with the device frame.
 */
export function SceneView({
  state,
  motion,
  source,
  covered = false,
  bayEmpty = false,
  ejecting = false,
}: SceneViewProps) {
  const root = useRef<HTMLDivElement>(null);
  // The last record on the platter, kept for the slide of an eject (the state is empty from its first frame).
  const live = state.kind === "record" ? state : null;
  const [kept, setKept] = useState(live);
  if (live !== null && kept !== live) setKept(live);
  const record = live ?? (ejecting ? kept : null);
  const albumId = record?.snapshot.album_id ?? null;
  const imageUrl = record?.sides?.image_url ?? null;
  const side = record ? currentSide(record.sides, record.snapshot) : null;
  const radii = useMemo(
    () => (side ? ringRadii(side.tracks.map((track) => track.duration_ms)) : []),
    [side],
  );

  // The rings of the side before this one, kept for a side change: the motion tells when they go.
  const sideKey = `${albumId}:${record?.snapshot.side}`;
  const [seen, setSeen] = useState({ sideKey, radii, before: radii });
  if (seen.sideKey !== sideKey) setSeen({ sideKey, radii, before: seen.radii });
  else if (seen.radii !== radii) setSeen({ ...seen, radii });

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
          <clipPath id={LABEL_CLIP_ID} clipPathUnits="objectBoundingBox">
            <path d={LABEL_CLIP_PATH} />
          </clipPath>
        </defs>
      </svg>
      <Layer layer="chassis" sheet="chassis" rect={layers.chassis} frame={0} />
      <Layer layer="bay" rect={bayCover}>
        {imageUrl !== null && !bayEmpty && <img className="scene__cover" src={imageUrl} alt="" />}
      </Layer>
      <Layer layer="record" sheet="record" rect={layers.record} frame={0} className="scene__disc scene__flat" />
      <Layer layer="flip" sheet="flip" rect={layers.record} className="scene__disc scene__flip" />
      <RingsLayer radii={radii} />
      {seen.before !== radii && <RingsLayer radii={seen.before} outgoing />}
      <Layer layer="sheen" sheet="sheen" rect={layers.record} className="scene__disc scene__flat" />
      <Layer layer="strobe" sheet="strobe" rect={layers.platter} />
      <Layer
        layer="label"
        rect={layers.label}
        className="scene__disc scene__flat scene__label"
        style={{ clipPath: `url(#${LABEL_CLIP_ID})` }}
      >
        {albumId !== null && <CenterLabel albumId={albumId} imageUrl={imageUrl} source={source} />}
      </Layer>
      <Layer layer="label-ring" sheet="label-ring" rect={layers.label} frame={0} className="scene__disc scene__flat" />
      <Layer layer="arm-base" sheet="arm-base" rect={layers.armBase} frame={0} style={away} />
      <Layer layer="cue-lever" sheet="cue-lever" rect={layers.cueLever} />
      <Layer
        layer="arm-shadow"
        rect={SHADOW_BOX}
        className="scene__shadow"
        style={{ clipPath: `url(#${CLIP_ID})`, ...away }}
      >
        <Layer sheet="arm-shadow" rect={{ x: 0, y: 0, ...shadowFrameSize }} />
      </Layer>
      <Layer
        layer="arm-shadow-ink"
        rect={SHADOW_BOX}
        className="scene__shadow"
        style={{ clipPath: `url(#${INK_CLIP_ID})`, ...away }}
      >
        <Layer sheet="arm-shadow" mask rect={{ x: 0, y: 0, ...shadowFrameSize }} />
      </Layer>
      <Layer layer="arm" sheet="arm" rect={armRect} style={away} />
      <Layer layer="target-light" sheet="target-light" rect={layers.targetLight} />
    </div>
  );
}
