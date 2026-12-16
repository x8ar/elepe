import { useLayoutEffect, useRef, useState } from "react";

import type { PaletteSource } from "../label/coverPalette";
import { DISC_SIZES, RECORD_SIZE, cellOffset, discSizeFrame, labelSize, ringSizeFrame } from "../motion/recordSizes";
import type { Trip } from "../motion/trip";
import type { Motion } from "../motion/useMotion";
import type { TurntableViewState } from "../turntableState";
import { CenterLabel } from "./CenterLabel";
import { Layer } from "./Layer";
import { ART_SIZE, layers } from "./layout";
import { LABEL_CLIP_IDS, SIZE_CLIP_IDS } from "./labelClip";
import "./scene.css";
import "./tripOverlay.css";

/** The first art row of the dither: the row under the title bar (`topBar` y + h), which is never dimmed. */
export const DITHER_TOP = layers.topBar.y + layers.topBar.h;

/** Writes an attribute only when its value changes, so a still overlay is never touched. */
function setAttr(el: HTMLElement, name: string, value: string | null) {
  if (el.getAttribute(name) === value) return;
  if (value === null) el.removeAttribute(name);
  else el.setAttribute(name, value);
}

function setVar(el: HTMLElement, name: string, value: number | string) {
  const text = String(value);
  if (el.style.getPropertyValue(name) !== text) el.style.setProperty(name, text);
}

export interface TripOverlayProps {
  /** The frame the overlay draws; written by `useMotion` without rendering again. */
  motion: Motion;
  /** The turntable state: the cover that travels is the cover of the album on the platter, or of the one that has just left. */
  state: TurntableViewState;
  /** Replaces the app's cover palette source (tests). */
  source?: PaletteSource;
}

/** The disc's layers, looked up once: the discs of the `record-size` sheet, and the record's own sprite at 125. */
function findDisc(root: HTMLElement) {
  const find = (name: string) => root.querySelector<HTMLElement>(`[data-layer="${name}"]`)!;
  return {
    sized: { shadow: find("disc-size-shadow"), body: find("disc-size"), ring: find("disc-size-ring") },
    seated: { shadow: find("disc-record-shadow"), body: find("disc-record"), ring: find("disc-record-ring") },
    label: find("disc-label"),
  };
}
type DiscLayers = ReturnType<typeof findDisc>;

/**
 * Draws the disc of one tick. A disc of the sheet is a record-sized cell whose own pixels start `cellOffset(size)`
 * in, so its layer sits that far before the box. The record at 125 is the `record` sprite and is placed by the box
 * too, not by its seat: on grow tick 13 it is one pixel up and left of the seat (R3-4), and its shadow, label and
 * ring go with it. Both shadows are the disc's own frame, so they follow its frame and its position. The label is
 * the one vector label in a layer `labelSize(size)` square on the disc's centre, clipped by the interior of the ring
 * frame that covers it (the clip of the record's own ring at 125); the sizes share the parity of their label, so the
 * two middles are one point. It returns the clip it put on the label, so a still tick writes nothing.
 */
function drawDisc(layersOf: DiscLayers, disc: NonNullable<Trip["disc"]>): string {
  const label = layersOf.label;
  const n = labelSize(disc.size);
  if (disc.size === RECORD_SIZE) {
    for (const target of [layersOf.seated.body, layersOf.seated.shadow]) {
      setVar(target, "--x", disc.box.x);
      setVar(target, "--y", disc.box.y);
    }
    setVar(layersOf.seated.shadow, "--oy", disc.shadow);
    const [x, y] = [disc.box.x + (disc.size - n) / 2, disc.box.y + (disc.size - n) / 2];
    placeLabel(label, x, y, n);
    // The record's own ring, 39 px, is on the label's box.
    placeLabel(layersOf.seated.ring, x, y, n);
    return `url(#${LABEL_CLIP_IDS[0]})`;
  }
  const frame = discSizeFrame(disc.size);
  const ring = ringSizeFrame(disc.size);
  if (frame === null || ring === null) return "";
  const at = cellOffset(disc.size);
  for (const target of [layersOf.sized.body, layersOf.sized.shadow, layersOf.sized.ring]) {
    setVar(target, "--x", disc.box.x - at);
    setVar(target, "--y", disc.box.y - at);
  }
  setVar(layersOf.sized.body, "--frame", frame);
  setVar(layersOf.sized.shadow, "--frame", frame);
  setVar(layersOf.sized.ring, "--frame", ring);
  setVar(layersOf.sized.shadow, "--oy", disc.shadow);
  placeLabel(label, disc.box.x + (disc.size - n) / 2, disc.box.y + (disc.size - n) / 2, n);
  return `url(#${SIZE_CLIP_IDS[frame]})`;
}

function placeLabel(label: HTMLElement, x: number, y: number, size: number) {
  setVar(label, "--x", x);
  setVar(label, "--y", y);
  setVar(label, "--w", size);
  setVar(label, "--h", size);
}

/**
 * What a load, an eject and a disc change draw above the device (R2-D2, R2-D3): a box the size of the device art
 * over the scene and the controls, with no pointer event and hidden from assistive technology (it is a picture;
 * the state is in the display and the views). Like `SceneView` it writes its layers from `motion.frame` and never
 * renders again: the dither is the level of the tick (`data-dim`, 1 for 25 % and 2 for 50 %, none for no trip),
 * the moving cover is the tick's box (`data-cover` and `--x --y --w --h` on its layer) and the disc is the tick's
 * size (`data-disc`, and `data-disc-above` while it is drawn over the cover). The disc is a frame of the
 * `record-size` sheet, or the `record` sprite at 125, with its shadow: never a scaled sprite.
 */
export function TripOverlay({ motion, state, source }: TripOverlayProps) {
  const root = useRef<HTMLDivElement>(null);
  const cover = useRef<HTMLDivElement>(null);
  // The album of the record that has just left is kept: an eject's state is empty from its first frame, and its cover and label still travel.
  const live = state.kind === "record" ? { albumId: state.snapshot.album_id, imageUrl: state.sides?.image_url ?? null } : undefined;
  const [kept, setKept] = useState(live ?? { albumId: null, imageUrl: null });
  if (live !== undefined && (kept.albumId !== live.albumId || kept.imageUrl !== live.imageUrl)) setKept(live);
  const { albumId, imageUrl } = live ?? kept;
  const { frame, subscribe } = motion;

  useLayoutEffect(() => {
    const el = root.current;
    const box = cover.current;
    if (el === null || box === null) return;
    const disc = findDisc(el);
    let clip = "";
    const draw = () => {
      const dim = frame.trip?.dim ?? 0;
      setAttr(el, "data-dim", dim === 0 ? null : String(dim));
      const flying = frame.trip?.disc ?? null;
      setAttr(el, "data-disc", flying === null ? null : String(flying.size));
      setAttr(el, "data-disc-above", flying?.above ? "" : null);
      setVar(disc.label, "--angle", `${Number(frame.labelAngle.toFixed(2))}deg`);
      if (flying !== null) {
        const next = drawDisc(disc, flying);
        if (next !== clip) {
          clip = next;
          disc.label.style.clipPath = next;
        }
      }
      const rect = frame.trip?.cover ?? null;
      setAttr(el, "data-cover", rect === null ? null : "");
      if (rect === null) return;
      setVar(box, "--x", rect.x);
      setVar(box, "--y", rect.y);
      setVar(box, "--w", rect.w);
      setVar(box, "--h", rect.h);
    };
    draw();
    return subscribe(draw);
  }, [frame, subscribe]);

  return (
    <div
      ref={root}
      className="trip"
      aria-hidden="true"
      style={{ "--art-w": ART_SIZE.width, "--art-h": ART_SIZE.height, "--dither-top": DITHER_TOP } as React.CSSProperties}
    >
      <div className="trip__dither" data-layer="dither" />
      <div className="trip__disc" data-layer="disc">
        <Layer layer="disc-size-shadow" sheet="record-size" mask rect={layers.record} frame={0} className="trip__sized" />
        <Layer layer="disc-size" sheet="record-size" rect={layers.record} frame={0} className="trip__sized" />
        <Layer layer="disc-record-shadow" sheet="record" mask rect={layers.record} frame={0} className="trip__seated" />
        <Layer layer="disc-record" sheet="record" rect={layers.record} frame={0} className="trip__seated" />
        <Layer layer="disc-label" rect={layers.label} className="scene__label">
          {albumId !== null && <CenterLabel albumId={albumId} imageUrl={imageUrl} source={source} />}
        </Layer>
        <Layer layer="disc-size-ring" sheet="record-size" rect={layers.record} frame={ringSizeFrame(DISC_SIZES[0]) ?? 0} className="trip__sized" />
        <Layer layer="disc-record-ring" sheet="label-ring" rect={layers.label} frame={0} className="trip__seated" />
      </div>
      <div ref={cover} className="trip__cover" data-layer="cover">
        {imageUrl !== null && <img src={imageUrl} alt="" />}
      </div>
    </div>
  );
}
