import { PixelButton } from "../../components/PixelButton";
import { Actions } from "./Actions";
import { flipTarget, type AlbumSidesView, type TurntableSnapshot } from "./turntableState";

export interface RunoutViewProps {
  snapshot: TurntableSnapshot;
  sides: AlbumSidesView | null;
  onFlip: () => void;
  onEject: () => void;
}

/**
 * The side has ended and the player is paused. Nothing plays until the
 * listener acts. Flipping is the first action; any side can be put on instead
 * from the back of the sleeve, with no confirmation because nothing is playing.
 */
export function RunoutView({ snapshot, sides, onFlip, onEject }: RunoutViewProps) {
  const target = snapshot.has_next_side ? flipTarget(sides, snapshot) : null;

  return (
    <>
      <p role="status">Nothing more will play until you act.</p>
      {!snapshot.has_next_side && <p>That was the last side.</p>}
      <Actions>
        {snapshot.has_next_side && (
          <PixelButton className="turntable__action" onClick={onFlip}>
            {target?.sameDisc === false ? `Put on side ${target.label}` : "Turn the record over"}
          </PixelButton>
        )}
        <PixelButton className="turntable__action" onClick={onEject}>
          Put back in the sleeve
        </PixelButton>
      </Actions>
    </>
  );
}
