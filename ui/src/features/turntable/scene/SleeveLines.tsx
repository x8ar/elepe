import type { CSSProperties } from "react";

import type { LineLevel } from "../motion/sleeveSteps";
import { DIM_TOP, sleeveMaskHalf, sleeveMaskWhole } from "./dimMask";
import { ART_SIZE } from "./layout";
import "./sleeveLines.css";

export interface SleeveLinesProps {
  /** The level of the sleeve step on screen (`linesFor`). */
  level: LineLevel;
  /** Settings is over the device: the lines would show beside it, so they are not drawn. */
  settingsOpen?: boolean;
}

/**
 * The lines across the background while the sleeve is out, so the deck does not look usable: one still layer between the
 * scene and the turntable's own controls and sleeve. It draws the level it is told and moves only when that changes. It
 * is decorative and takes no pointer.
 */
export function SleeveLines({ level, settingsOpen = false }: SleeveLinesProps) {
  return (
    <div
      className="sleeve-lines"
      aria-hidden="true"
      data-level={settingsOpen || level === "none" ? undefined : level}
      style={
        {
          "--art-w": ART_SIZE.width,
          "--art-h": ART_SIZE.height,
          "--dither-top": DIM_TOP,
          "--lines-half": `url("${sleeveMaskHalf()}")`,
          "--lines-whole": `url("${sleeveMaskWhole()}")`,
        } as CSSProperties
      }
    />
  );
}
