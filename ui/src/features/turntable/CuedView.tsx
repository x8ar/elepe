import { IconKey } from "../../components/IconKey";
import { Actions } from "./Actions";

export interface CuedViewProps {
  onEject: () => void;
  /** A trip is running: the key says so (`aria-disabled`) and the caller sends nothing. */
  disabled?: boolean;
}

/**
 * A record waiting on the platter with the needle up. Nothing is playing, so
 * choosing another side or cueing another track (on the back of the sleeve)
 * takes effect at once; the listener then drops the needle on purpose, with the
 * Drop/Lift key on the chassis (`DropLiftKey`).
 */
export function CuedView({ onEject, disabled }: CuedViewProps) {
  return (
    <Actions>
      <IconKey icon="back" label="Put back in the sleeve" aria-disabled={disabled || undefined} onClick={onEject} />
    </Actions>
  );
}
