import { useLayoutEffect, useRef, type ReactNode } from "react";

import type { Motion } from "../motion/useMotion";
import { Layer } from "./Layer";
import { ART_SIZE } from "./layout";
import "./panelStage.css";

/** The two art rows above the shelf panel where the arm reaches, and the span the chassis strip covers (R3-3, R5-7). */
const STRIP = { x: 10, y: 62, w: 180, h: 2 };

export interface PanelStageProps {
  /** The frame the stage draws; written by `useMotion` without rendering again. */
  motion: Motion;
  /**
   * The panel cannot be reached while a record is on the platter or an eject runs (from the React state: nothing in it
   * can be pressed, reached or announced while the stage hides it or while it comes back).
   */
  inert: boolean;
  /** The shelf panel, always mounted: the stage shows it or hides it, it never unmounts or copies it. */
  children: ReactNode;
}

/** Writes an attribute only when its value changes, so a still stage is never touched. */
function setAttr(el: HTMLElement, name: string, value: string | null) {
  if (el.getAttribute(name) === value) return;
  if (value === null) el.removeAttribute(name);
  else el.setAttribute(name, value);
}

/**
 * The shelf panel, shown whole or not at all (R5-7, replacing the cell-by-cell dissolve of R3-3). In the same motion
 * draw as the trip overlay it writes whether the panel is drawn from `frame.shelf`: `hidden` at level 0, `data-shelf` (the
 * level) at 1 to 15, which the style sheet hides whole, and nothing at 16, when the panel is shown. There is no mask
 * anywhere in a trip. React never owns that `hidden` or the mark (a commit can land a tick late, which was the empty
 * tick), only `inert`. The chassis strip on art rows 62 and 63 goes with the panel.
 */
export function PanelStage({ motion, inert, children }: PanelStageProps) {
  const root = useRef<HTMLDivElement>(null);
  const { frame, subscribe } = motion;

  useLayoutEffect(() => {
    const el = root.current;
    if (el === null) return;
    const draw = () => {
      const level = frame.shelf;
      setAttr(el, "hidden", level === 0 ? "" : null);
      setAttr(el, "data-shelf", level > 0 && level < 16 ? String(level) : null);
    };
    draw();
    return subscribe(draw);
  }, [frame, subscribe]);

  return (
    <div
      ref={root}
      className="panel-stage"
      inert={inert}
      style={{ "--art-w": ART_SIZE.width, "--art-h": ART_SIZE.height } as React.CSSProperties}
    >
      {children}
      <Layer layer="stage-strip" sheet="chassis" rect={STRIP} frame={0} className="panel-stage__strip" aria-hidden />
    </div>
  );
}
