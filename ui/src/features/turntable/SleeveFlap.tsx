import { placed } from "../../components/placed";
import type { SleeveStep } from "./motion/sleeveSteps";

export interface SleeveFlapProps {
  step: SleeveStep;
  /** The cover, drawn on the front. */
  imageUrl: string | null;
  /**
   * A click on the box. While the sleeve moves it is the device's only control
   * the pointer can reach, so the click closes the sleeve or reverses the motion.
   */
  onClick?: () => void;
}

/**
 * The sleeve while it is pulled out or put back: one frame of the pull-out, a
 * box of whole art pixels showing the cover (front) or the bare back. It is a
 * picture that takes the pointer (a click on it closes the sleeve or reverses
 * the motion; the keyboard has Escape and Close), so nothing behind it is
 * activated. The real back of the sleeve is mounted under it from the first
 * step (not drawn while it moves) and is what is seen at rest.
 */
export function SleeveFlap({ step, imageUrl, onClick }: SleeveFlapProps) {
  return (
    <div
      className="sleeve-flap placed"
      style={placed(step.rect)}
      data-phase={step.phase}
      data-face={step.face}
      aria-hidden="true"
      onClick={onClick}
    >
      {step.face === "front" && imageUrl !== null && <img src={imageUrl} alt="" />}
    </div>
  );
}
