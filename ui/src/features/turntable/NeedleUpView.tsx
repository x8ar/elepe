import { PixelButton } from "../../components/PixelButton";
import { formatDuration } from "../shelf/format";
import { Actions } from "./Actions";
import {
  currentSide,
  type AlbumSidesView,
  type TurntableSnapshot,
} from "./turntableState";

export interface NeedleUpViewProps {
  snapshot: TurntableSnapshot;
  sides: AlbumSidesView | null;
  onDrop: () => void;
  onEject: () => void;
}

/**
 * The needle is lifted. Resuming is one action. Putting another side on the
 * platter or cueing another track gives up the place on this side, so it takes
 * the confirmation gesture on the back of the sleeve.
 */
export function NeedleUpView({ snapshot, sides, onDrop, onEject }: NeedleUpViewProps) {
  const side = currentSide(sides, snapshot);

  return (
    <>
      {side && snapshot.side_ms !== null && (
        <p>{`The needle is up at ${formatDuration(snapshot.side_ms)} of ${formatDuration(side.duration_ms)}.`}</p>
      )}
      <Actions>
        <PixelButton className="turntable__action" onClick={() => onDrop()}>
          Resume
        </PixelButton>
        <PixelButton className="turntable__action" onClick={onEject}>
          Put back in the sleeve
        </PixelButton>
      </Actions>
    </>
  );
}
