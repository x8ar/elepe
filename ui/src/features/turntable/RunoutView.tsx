import { IconKey } from "../../components/IconKey";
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
 * The display says the side has run out; the two lines here say the rest to a
 * listener who cannot see it. The flip key shows a word that fits the strip
 * ("Flip", or "Side C" for another disc); its name starts with that word and
 * says the rest ("Flip: turn the record over", "Put on side C"), so what is
 * shown is part of what is announced.
 */
export function RunoutView({ snapshot, sides, onFlip, onEject }: RunoutViewProps) {
  const target = snapshot.has_next_side ? flipTarget(sides, snapshot) : null;
  const otherDisc = target?.sameDisc === false;

  return (
    <>
      <p role="status" className="sr-only">
        Nothing more will play until you act.
      </p>
      {!snapshot.has_next_side && <p className="sr-only">That was the last side.</p>}
      <Actions>
        {snapshot.has_next_side && (
          <PixelButton
            className="turntable__action"
            aria-label={otherDisc ? `Put on side ${target.label}` : "Flip: turn the record over"}
            onClick={onFlip}
          >
            {otherDisc ? `Side ${target.label}` : "Flip"}
          </PixelButton>
        )}
        <IconKey icon="back" label="Put back in the sleeve" onClick={onEject} />
      </Actions>
    </>
  );
}
