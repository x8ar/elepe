import { IconKey } from "../../components/IconKey";
import { Actions } from "./Actions";

export interface NeedleUpViewProps {
  onEject: () => void;
}

/**
 * The needle is lifted; the display says where (heading and clock). Resuming is
 * one action, the Drop/Lift key on the chassis (`DropLiftKey`). Putting another
 * side on the platter or cueing another track gives up the place on this side,
 * so it takes the confirmation gesture on the back of the sleeve.
 */
export function NeedleUpView({ onEject }: NeedleUpViewProps) {
  return (
    <Actions>
      <IconKey icon="back" label="Put back in the sleeve" onClick={onEject} />
    </Actions>
  );
}
