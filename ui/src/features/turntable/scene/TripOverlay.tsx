import { useLayoutEffect, useRef, useState } from "react";

import { RECORD_SIZE, cellOffset, discSizeFrame } from "../motion/recordSizes";
import type { Trip } from "../motion/trip";
import type { Motion } from "../motion/useMotion";
import type { TurntableViewState } from "../turntableState";
import { Layer } from "./Layer";
import { ART_SIZE, layers } from "./layout";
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

function setVar(el: HTMLElement, name: string, value: number) {
  const text = String(value);
  if (el.style.getPropertyValue(name) !== text) el.style.setProperty(name, text);
}

export interface TripOverlayProps {
  /** The frame the overlay draws; written by `useMotion` without rendering again. */
  motion: Motion;
  /** The turntable state: the cover that travels is the cover of the album on the platter, or of the one that has just left. */
  state: TurntableViewState;
}

/** The disc's layers, looked up once: the discs of the `record-size` sheet, and the record's own sprite at 125. */
function findDisc(root: HTMLElement) {
  const find = (name: string) => root.querySelector<HTMLElement>(`[data-layer="${name}"]`)!;
  return {
    sized: { shadow: find("disc-size-shadow"), body: find("disc-size") },
    seated: { shadow: find("disc-record-shadow") },
  };
}
type DiscLayers = ReturnType<typeof findDisc>;

/**
 * Draws the disc of one tick. A disc of the sheet is a record-sized cell whose own pixels start `cellOffset(size)`
 * in, so its layer sits that far before the box; the record at 125 is the `record` sprite on the record's own rect
 * and only its shadow moves. Both shadows are the disc's own frame, so they follow its frame and its position.
 */
function drawDisc(layersOf: DiscLayers, disc: NonNullable<Trip["disc"]>) {
  if (disc.size === RECORD_SIZE) {
    setVar(layersOf.seated.shadow, "--oy", disc.shadow);
    return;
  }
  const frame = discSizeFrame(disc.size);
  if (frame === null) return;
  const at = cellOffset(disc.size);
  for (const target of [layersOf.sized.body, layersOf.sized.shadow]) {
    setVar(target, "--x", disc.box.x - at);
    setVar(target, "--y", disc.box.y - at);
    setVar(target, "--frame", frame);
  }
  setVar(layersOf.sized.shadow, "--oy", disc.shadow);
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
export function TripOverlay({ motion, state }: TripOverlayProps) {
  const root = useRef<HTMLDivElement>(null);
  const cover = useRef<HTMLDivElement>(null);
  // The cover of the record that has just left is kept: an eject's state is empty from its first frame, and the cover still travels.
  const live = state.kind === "record" ? (state.sides?.image_url ?? null) : undefined;
  const [kept, setKept] = useState<string | null>(live ?? null);
  if (live !== undefined && kept !== live) setKept(live);
  const imageUrl = live ?? kept;
  const { frame, subscribe } = motion;

  useLayoutEffect(() => {
    const el = root.current;
    const box = cover.current;
    if (el === null || box === null) return;
    const disc = findDisc(el);
    const draw = () => {
      const dim = frame.trip?.dim ?? 0;
      setAttr(el, "data-dim", dim === 0 ? null : String(dim));
      const flying = frame.trip?.disc ?? null;
      setAttr(el, "data-disc", flying === null ? null : String(flying.size));
      setAttr(el, "data-disc-above", flying?.above ? "" : null);
      if (flying !== null) drawDisc(disc, flying);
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
      </div>
      <div ref={cover} className="trip__cover" data-layer="cover">
        {imageUrl !== null && <img src={imageUrl} alt="" />}
      </div>
    </div>
  );
}
