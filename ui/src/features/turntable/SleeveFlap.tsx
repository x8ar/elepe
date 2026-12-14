import { placed } from "../../components/placed";
import type { SleeveStep } from "./motion/sleeveSteps";

export interface SleeveFlapProps {
  step: SleeveStep;
  /** The cover, drawn on the front. */
  imageUrl: string | null;
}

/**
 * The sleeve while it is pulled out or put back: one frame of the pull-out, a
 * box of whole art pixels showing the cover (front) or the bare back. It is a
 * picture, not a control: the real back of the sleeve is mounted under it from
 * the first step (not drawn while it moves) and is what is seen at rest.
 */
export function SleeveFlap({ step, imageUrl }: SleeveFlapProps) {
  return (
    <div
      className="sleeve-flap placed"
      style={placed(step.rect)}
      data-phase={step.phase}
      data-face={step.face}
      aria-hidden="true"
    >
      {step.face === "front" && imageUrl !== null && <img src={imageUrl} alt="" />}
    </div>
  );
}
