import { useLayoutEffect, useRef } from "react";

import type { Motion } from "../motion/useMotion";
import { ART_SIZE, layers } from "./layout";
import "./tripOverlay.css";

/** The first art row of the dither: the row under the title bar (`topBar` y + h), which is never dimmed. */
export const DITHER_TOP = layers.topBar.y + layers.topBar.h;

/** Writes an attribute only when its value changes, so a still overlay is never touched. */
function setAttr(el: HTMLElement, name: string, value: string | null) {
  if (el.getAttribute(name) === value) return;
  if (value === null) el.removeAttribute(name);
  else el.setAttribute(name, value);
}

export interface TripOverlayProps {
  /** The frame the overlay draws; written by `useMotion` without rendering again. */
  motion: Motion;
}

/**
 * What a load, an eject and a disc change draw above the device (R2-D2, R2-D3): a box the size of the device art
 * over the scene and the controls, with no pointer event and hidden from assistive technology (it is a picture;
 * the state is in the display and the views). Like `SceneView` it writes its layers from `motion.frame` and never
 * renders again: the dither is the level of the tick (`data-dim`, 1 for 25 % and 2 for 50 %, none for no trip).
 * The cover and the disc come with 5.69k and 5.69m.
 */
export function TripOverlay({ motion }: TripOverlayProps) {
  const root = useRef<HTMLDivElement>(null);
  const { frame, subscribe } = motion;

  useLayoutEffect(() => {
    const el = root.current;
    if (el === null) return;
    const draw = () => {
      const dim = frame.trip?.dim ?? 0;
      setAttr(el, "data-dim", dim === 0 ? null : String(dim));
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
    </div>
  );
}
