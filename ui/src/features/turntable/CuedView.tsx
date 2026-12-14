import { PixelButton } from "../../components/PixelButton";
import { Actions } from "./Actions";

export interface CuedViewProps {
  onDrop: () => void;
  onEject: () => void;
}

/**
 * A record waiting on the platter with the needle up. Nothing is playing, so
 * choosing another side or cueing another track (on the back of the sleeve)
 * takes effect at once; the listener then drops the needle on purpose.
 */
export function CuedView({ onDrop, onEject }: CuedViewProps) {
  return (
    <Actions>
      <PixelButton className="turntable__action" onClick={() => onDrop()}>
        Drop the needle
      </PixelButton>
      <PixelButton className="turntable__action" onClick={onEject}>
        Put back in the sleeve
      </PixelButton>
    </Actions>
  );
}
