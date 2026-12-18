import { useLayoutEffect, useRef, useState } from "react";

import type { PaletteSource } from "../label/coverPalette";
import { DISC_SIZES, RECORD_SIZE, cellOffset, discSizeFrame, labelSize, ringSizeFrame, ringsSizeFrame } from "../motion/recordSizes";
import { flightRings } from "../motion/rings";
import { SHELF_SHOWN_FROM, type Trip } from "../motion/trip";
import type { Motion } from "../motion/useMotion";
import type { TurntableViewState } from "../turntableState";
import type { RecordState } from "../useShownRecord";
import { CenterLabel } from "./CenterLabel";
import { DIM_TOP, dimMask, dimMaskHalf, dimMaskWhole, dimMaskWholeHalf } from "./dimMask";
import { Layer } from "./Layer";
import { ART_SIZE, anchors, layers } from "./layout";
import { LABEL_CLIP_IDS, SIZE_CLIP_IDS } from "./labelClip";
import { RingsLayer } from "./RingsLayer";
import { useSideRecord } from "./useSideRecord";
import { sheet } from "./sprites";
import { useSideRings } from "./useSideRings";
import "./scene.css";
import "./tripOverlay.css";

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
  /**
   * The record the overlay draws (`useShownRecord`): the one on the platter and, through an eject, the one that has just
   * left, whose cover, label and rings still travel. Without it, the state's own.
   */
  shown?: RecordState | null;
  /**
   * The cover the shelf holds for an album: the moving cover is `sides?.image_url ?? coverOf(id)`, so it is a picture on
   * tick 1, before the sides are known, and it keeps its first url for the whole trip (R3-5).
   */
  coverOf?: (albumId: string) => string | null;
  /** Replaces the app's cover palette source (tests). */
  source?: PaletteSource;
}

/**
 * The overlay's own crisp copy of the spindle (R3-2, R3-3): the scene's layer at (76, 130), 5 x 5. The seated record is
 * never dimmed and its hole is part of it, so while the 125 disc is on its seat the hole shows this copy and not the
 * dimmed deck; in flight the hole shows the deck.
 */
const spindleSheet = sheet("spindle");
const spindleRect = {
  x: anchors.spindle.x - spindleSheet.anchor.x,
  y: anchors.spindle.y - spindleSheet.anchor.y,
  w: spindleSheet.frame.w,
  h: spindleSheet.frame.h,
};

/** The disc's layers, looked up once: the discs of the `record-size` sheet, and the record's own sprite at 125. */
function findDisc(root: HTMLElement) {
  const find = (name: string) => root.querySelector<HTMLElement>(`[data-layer="${name}"]`)!;
  return {
    sized: { shadow: find("disc-size-shadow"), body: find("disc-size"), ring: find("disc-size-ring") },
    seated: { shadow: find("disc-record-shadow"), body: find("disc-record"), ring: find("disc-record-ring"), sheen: find("disc-sheen") },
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
    for (const target of [layersOf.seated.body, layersOf.seated.shadow, layersOf.seated.sheen]) {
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

/** The ring layers of one set (the arriving side's or the leaving side's), looked up once: the 125 ones and the `rings-size` ones. */
function findRings(root: HTMLElement, leaving: boolean) {
  const all = (name: string) => [...root.querySelectorAll<HTMLElement>(`[data-layer="${name}${leaving ? "-outgoing" : ""}"]`)];
  return { seated: all("disc-ring"), sized: all("disc-ring-size") };
}
type RingLayers = ReturnType<typeof findRings>;

/**
 * Draws the rings of one set on the disc of one tick (R3-1). At 125 they are the `rings` frames the layers were
 * rendered with, moved with the disc's box. Below it each ring is a frame of `rings-size` (one circle per diameter,
 * from `flightRings`) on the same cell as the disc's own, so it is never scaled; a layer with no ring at this size
 * (rings merged on a small disc) is off.
 */
function drawRings(rings: RingLayers, radii: readonly number[], disc: NonNullable<Trip["disc"]>) {
  if (disc.size === RECORD_SIZE) {
    for (const el of rings.seated) {
      setVar(el, "--x", disc.box.x);
      setVar(el, "--y", disc.box.y);
    }
    return;
  }
  const diameters = flightRings(radii, disc.size);
  const at = cellOffset(disc.size);
  rings.sized.forEach((el, k) => {
    const frame = diameters[k] === undefined ? null : ringsSizeFrame(diameters[k]!);
    setAttr(el, "data-off", frame === null ? "" : null);
    if (frame === null) return;
    setVar(el, "--x", disc.box.x - at);
    setVar(el, "--y", disc.box.y - at);
    setVar(el, "--frame", frame);
  });
}

/**
 * The rings a disc in flight carries (R3-1): one layer per ring of the side, in the `rings` sheet for the record
 * itself and in `rings-size` for every other size, drawn only at the size that has them. The overlay writes which
 * frame and where from `flightRings` on every tick.
 */
function FlightRings({ radii, outgoing }: { radii: readonly number[]; outgoing: boolean }) {
  const suffix = outgoing ? "-outgoing" : "";
  const side = outgoing ? "trip__rings-out" : "trip__rings-in";
  return (
    <>
      <RingsLayer radii={radii} outgoing={outgoing} flight />
      {radii.map((radius) => (
        <Layer
          key={radius}
          layer={`disc-ring-size${suffix}`}
          sheet="rings-size"
          rect={layers.record}
          frame={0}
          className={`trip__ring trip__sized ${side}`}
        />
      ))}
    </>
  );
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
 * renders again: the dim is drawn on any tick whose level is above 0 (`data-dim`, the level, none for 0 or no trip); it
 * carries its masks once (R5-7 whole lines with the platter and the bay clear, `--dim-mask`; R5-8 the interlaced half of
 * them, `--dim-mask-half`; R5-9 the same two with no holes, `--dim-mask-whole` and `--dim-mask-whole-half`, for the ticks
 * that draw the shelf panel under the lines) and the style sheet picks one by the level and by `data-panel`, which the
 * overlay writes from the tick's own shelf level (`frame.shelf`, the panel's own input) and never reads from the DOM. The moving cover is the tick's box (`data-cover` and
 * `--x --y --w --h` on its layer), with the crate cover's 1 px border inside the box on every tick (R5-9), and the disc is the tick's
 * size (`data-disc`, and `data-disc-above` while it is drawn over the cover). The disc is a frame of the
 * `record-size` sheet, or the `record` sprite at 125, with its shadow: never a scaled sprite.
 */
export function TripOverlay({ motion, state, shown: provided, coverOf, source }: TripOverlayProps) {
  const root = useRef<HTMLDivElement>(null);
  const cover = useRef<HTMLDivElement>(null);
  const shown = provided === undefined ? (state.kind === "record" ? state : null) : provided;
  const albumId = shown?.snapshot.album_id ?? null;
  const wanted = shown === null ? null : (shown.sides?.image_url ?? coverOf?.(albumId ?? "") ?? null);
  // The first url the album's cover had is the one the whole trip draws: the sides arriving with another one change
  // nothing, so the picture never changes under the listener. A cover with no url at first takes the one that comes.
  const [latched, setLatched] = useState<{ albumId: string | null; url: string | null }>({ albumId: null, url: null });
  if (latched.albumId !== albumId || (latched.url === null && wanted !== null)) setLatched({ albumId, url: wanted });
  const imageUrl = latched.albumId === albumId ? latched.url : wanted;
  // The rings of the side on show and of the side before it: a disc change has the state on the new side from its first tick.
  const { radii, before } = useSideRings(shown);
  // The label of the record on show and of the one before it, kept for a change of disc as the rings are (R4-7).
  const labels = useSideRecord(shown);
  const { frame, subscribe } = motion;

  useLayoutEffect(() => {
    const el = root.current;
    const box = cover.current;
    if (el === null || box === null) return;
    const disc = findDisc(el);
    const [arriving, leaving] = [findRings(el, false), findRings(el, true)];
    let clip = "";
    const draw = () => {
      const dim = frame.trip?.dim ?? 0;
      // The side that leaves keeps its rings until the motion says it has gone (R3-1), as in the scene.
      setAttr(el, "data-outgoing", frame.outgoing ? "" : null);
      setAttr(el, "data-dim", dim === 0 ? null : String(dim));
      // The panel is drawn on this tick (shelf level 11, 13 or 16): the dim over it has no holes (R5-9), from the frame's own shelf level.
      setAttr(el, "data-panel", frame.shelf >= SHELF_SHOWN_FROM ? "" : null);
      const flying = frame.trip?.disc ?? null;
      setAttr(el, "data-disc", flying === null ? null : String(flying.size));
      setAttr(el, "data-disc-above", flying?.above ? "" : null);
      // The crisp spindle shows while the 125 disc is on its seat, whatever its shadow; on grow tick 13 it is one pixel off.
      const onSeat = flying !== null && flying.size === RECORD_SIZE && flying.box.x === layers.record.x && flying.box.y === layers.record.y;
      setAttr(el, "data-disc-seat", onSeat ? "" : null);
      // The sheen and the label are the scene's own frame and angle, so the hand-off from the overlay to the seated record changes no pixel.
      setVar(disc.seated.sheen, "--frame", frame.sheen);
      setVar(disc.label, "--angle", `${Number(frame.labelAngle.toFixed(2))}deg`);
      if (flying !== null) {
        drawRings(frame.outgoing ? leaving : arriving, frame.outgoing ? before : radii, flying);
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
  }, [frame, subscribe, radii, before]);

  return (
    <div
      ref={root}
      className="trip"
      aria-hidden="true"
      style={{ "--art-w": ART_SIZE.width, "--art-h": ART_SIZE.height, "--dither-top": DIM_TOP } as React.CSSProperties}
    >
      <div
        className="trip__dither"
        data-layer="dither"
        style={
          {
            "--dim-mask": `url("${dimMask()}")`,
            "--dim-mask-half": `url("${dimMaskHalf()}")`,
            "--dim-mask-whole": `url("${dimMaskWhole()}")`,
            "--dim-mask-whole-half": `url("${dimMaskWholeHalf()}")`,
          } as React.CSSProperties
        }
      />
      <div className="trip__disc" data-layer="disc">
        <Layer layer="disc-size-shadow" sheet="record-size" mask rect={layers.record} frame={0} className="trip__sized trip__shadow" />
        <Layer layer="disc-size" sheet="record-size" rect={layers.record} frame={0} className="trip__sized" />
        <Layer layer="disc-record-shadow" sheet="record" mask rect={layers.record} frame={0} className="trip__seated trip__shadow" />
        <Layer layer="disc-record" sheet="record" rect={layers.record} frame={0} className="trip__seated" />
        <FlightRings radii={radii} outgoing={false} />
        {before !== radii && <FlightRings radii={before} outgoing />}
        <Layer layer="disc-sheen" sheet="sheen" rect={layers.record} frame={0} className="trip__seated" />
        <Layer layer="disc-label" rect={layers.label} className="scene__label">
          {albumId !== null && labels.before !== labels.record && (
            <CenterLabel albumId={albumId} imageUrl={imageUrl} source={source} record={labels.before} outgoing />
          )}
          {albumId !== null && <CenterLabel albumId={albumId} imageUrl={imageUrl} source={source} record={labels.record} />}
        </Layer>
        <Layer layer="disc-size-ring" sheet="record-size" rect={layers.record} frame={ringSizeFrame(DISC_SIZES[0]) ?? 0} className="trip__sized" />
        <Layer layer="disc-record-ring" sheet="label-ring" rect={layers.label} frame={0} className="trip__seated" />
        <Layer layer="disc-spindle" sheet="spindle" rect={spindleRect} frame={0} className="trip__spindle" />
      </div>
      <div ref={cover} className="trip__cover" data-layer="cover">
        {imageUrl !== null && <img src={imageUrl} alt="" />}
      </div>
    </div>
  );
}
