import { useState, type KeyboardEvent, type PointerEvent } from "react";

import { FocusRing } from "../../../components/FocusRing";
import { Layer } from "../scene/Layer";
import { layers } from "../scene/layout";
import { capPosition, keyStep, valueFromColumn } from "./fader";
import type { Shown } from "./volumeStore";
import "./fader.css";

export interface FaderViewProps {
  shown: Shown;
  /** The listener moved the fader to this percent. */
  onInput: (percent: number) => void;
}

/** The accessible text for a fader that cannot be used. */
const WHY: Record<Exclude<Shown["kind"], "level">, string> = {
  checking: "Checking the volume",
  unavailable: "The volume could not be read",
  no_device: "No device available",
  unsupported: "This device cannot change volume",
  logged_out: "Log in to control the volume",
};

const CAP_SIZE = { w: 9, h: 13 };

/**
 * The focus ring's box: the volume rect and 1 art px of air on each side. The
 * ring's own two pixels are drawn outside its box, so with the speaker glyphs
 * at the two ends of the rect they stay 1 art px clear of the ring (G3 F25).
 */
const RING_AIR = 1;
const ringRect = {
  x: layers.volume.x - RING_AIR,
  y: layers.volume.y,
  w: layers.volume.w + 2 * RING_AIR,
  h: layers.volume.h,
};

/**
 * The volume fader. The channel, the scale and the speakers are part of the
 * chassis art; this draws the cap over them and takes the input. It is one
 * slider: arrow keys, Page Up and Page Down, Home and End, or the pointer,
 * which jumps to where it was pressed and then drags. Without a device, or on
 * one that cannot change volume, it shows no cap (no made-up value), ignores
 * input and says why. Presentational: the store owns the level.
 */
export function FaderView({ shown, onInput }: FaderViewProps) {
  const [held, setHeld] = useState(false);
  const level = shown.kind === "level" ? shown.percent : null;

  const fromPointer = (event: PointerEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    if (box.width === 0) return;
    const pixel = box.width / layers.volume.w;
    onInput(valueFromColumn(layers.volume.x + Math.floor((event.clientX - box.left) / pixel)));
  };

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (level === null) return;
    event.currentTarget.focus();
    event.currentTarget.setPointerCapture?.(event.pointerId);
    setHeld(true);
    fromPointer(event);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (level === null) return;
    const next = keyStep(event.key, level);
    if (next === null) return;
    event.preventDefault();
    onInput(next);
  };

  const release = () => setHeld(false);
  const position = capPosition(level ?? 0);

  return (
    <>
      <FocusRing rect={ringRect} className="fader-ring">
        <div
          role="slider"
          aria-label="Volume"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={level ?? undefined}
          aria-valuetext={level === null ? WHY[shown.kind as keyof typeof WHY] : undefined}
          aria-disabled={level === null ? true : undefined}
          tabIndex={0}
          className="fader"
          onKeyDown={onKeyDown}
          onPointerDown={onPointerDown}
          onPointerMove={(event) => held && fromPointer(event)}
          onPointerUp={release}
          onPointerCancel={release}
        >
          {level !== null && (
            <Layer
              layer="fader-cap"
              sheet="fader-cap"
              frame={held ? 1 : 0}
              rect={{
                x: position.x - layers.volume.x,
                y: position.y - layers.volume.y,
                ...CAP_SIZE,
              }}
            />
          )}
        </div>
      </FocusRing>
    </>
  );
}
