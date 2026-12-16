import { useLayoutEffect, useRef, type ReactNode } from "react";

import { bayerTile } from "../motion/bayer";
import type { Motion } from "../motion/useMotion";
import { Layer } from "./Layer";
import { ART_SIZE } from "./layout";
import "./panelStage.css";

/** The two art rows above the shelf panel where the arm reaches, and the span the chassis strip covers (R3-3). */
const STRIP = { x: 10, y: 62, w: 180, h: 2 };

export interface PanelStageProps {
  /** The frame the stage draws; written by `useMotion` without rendering again. */
  motion: Motion;
  /**
   * The panel cannot be reached while a record is on the platter or an eject runs (from the React state: the panel is
   * drawn, so the dissolve shows it, but nothing in it can be pressed, reached or announced).
   */
  inert: boolean;
  /** The shelf panel, always mounted: the stage dissolves it, it never unmounts or copies it. */
  children: ReactNode;
}

/** Writes an attribute only when its value changes, so a still stage is never touched. */
function setAttr(el: HTMLElement, name: string, value: string | null) {
  if (el.getAttribute(name) === value) return;
  if (value === null) el.removeAttribute(name);
  else el.setAttribute(name, value);
}

/**
 * The shelf panel and what dissolves it (R3-3). In the same motion draw as the trip overlay it writes how much of
 * the panel is drawn from `frame.shelf`: `hidden` at level 0, the mask of `bayerTile(level)` at 1 to 15 and no mask
 * at 16. React never owns that `hidden` or the mask (a commit can land a tick late, which was the empty tick), only
 * `inert`. The chassis strip on art rows 62 and 63 goes with the panel under the same mask.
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
      const masked = level > 0 && level < 16;
      setAttr(el, "data-shelf", masked ? String(level) : null);
      if (!masked) return;
      const tile = `url("${bayerTile(level)}")`;
      if (el.style.getPropertyValue("--tile") !== tile) el.style.setProperty("--tile", tile);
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
