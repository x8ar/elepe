import { useLayoutEffect, useRef, type CSSProperties } from "react";

import type { LineLevel } from "../motion/sleeveSteps";
import { DIM_WHOLE_FROM } from "../motion/trip";
import type { Motion } from "../motion/useMotion";
import { DIM_TOP, sleeveMaskHalf, sleeveMaskHeld, sleeveMaskWhole } from "./dimMask";
import { ART_SIZE } from "./layout";
import "./sleeveLines.css";

export interface SleeveLinesProps {
  /** The engine, whose frame says when a trip's own lines are whole. */
  motion: Pick<Motion, "frame" | "subscribe">;
  /** The level of the lines (`useSleeveLines`). */
  level: LineLevel;
  /** Settings is over the device: the lines would show beside it, so they are not drawn. */
  settingsOpen?: boolean;
}

/**
 * The lines across the background while the sleeve is out, so the deck does not look usable: one still layer between the
 * scene and the turntable's own controls and sleeve. It draws the level it is told and moves only when that changes. It
 * is decorative and takes no pointer.
 *
 * A `held` level waits for an eject's trip: like `TripOverlay` it reads the engine's frame on every write, so the draw
 * that makes the trip's lines whole is the one that takes these away, and they stay away until the level leaves `held`.
 * The wait goes on while Settings hides them.
 */
export function SleeveLines({ motion, level, settingsOpen = false }: SleeveLinesProps) {
  const root = useRef<HTMLDivElement>(null);
  const handedOver = useRef(false);
  const { frame, subscribe } = motion;

  // The level is written here alone, so a render never puts back what a frame has taken away.
  useLayoutEffect(() => {
    const el = root.current;
    if (el === null) return;
    if (level !== "held") handedOver.current = false;
    const draw = () => {
      if (level === "held" && (frame.trip?.dim ?? 0) >= DIM_WHOLE_FROM) handedOver.current = true;
      if (settingsOpen || level === "none" || handedOver.current) el.removeAttribute("data-level");
      else el.setAttribute("data-level", level);
    };
    draw();
    return subscribe(draw);
  }, [level, settingsOpen, frame, subscribe]);

  return (
    <div
      ref={root}
      className="sleeve-lines"
      aria-hidden="true"
      style={
        {
          "--art-w": ART_SIZE.width,
          "--art-h": ART_SIZE.height,
          "--dither-top": DIM_TOP,
          "--lines-half": `url("${sleeveMaskHalf()}")`,
          "--lines-whole": `url("${sleeveMaskWhole()}")`,
          "--lines-held": `url("${sleeveMaskHeld()}")`,
        } as CSSProperties
      }
    />
  );
}
