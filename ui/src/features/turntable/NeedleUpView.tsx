import { IconKey } from "../../components/IconKey";
import { Actions } from "./Actions";

export interface NeedleUpViewProps {
  onEject: () => void;
  /** A trip is running: the key says so (`aria-disabled`) and the caller sends nothing. */
  disabled?: boolean;
}

/**
 * The needle is lifted; the display says where (heading and clock). Resuming is
 * one action, the Drop/Lift key on the chassis (`DropLiftKey`). Putting another
 * side on the platter or cueing another track gives up the place on this side,
 * so it takes the confirmation gesture on the back of the sleeve.
 */
export function NeedleUpView({ onEject, disabled }: NeedleUpViewProps) {
  return (
    <Actions>
      <IconKey icon="back" label="Put back in the sleeve" aria-disabled={disabled || undefined} onClick={onEject} />
    </Actions>
  );
}
