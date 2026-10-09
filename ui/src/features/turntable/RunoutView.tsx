import { SideChooser } from "./SideChooser";
import { flipTarget, type AlbumSidesView, type TurntableSnapshot } from "./turntableState";

export interface RunoutViewProps {
  snapshot: TurntableSnapshot;
  sides: AlbumSidesView | null;
  onChooseSide: (side: number) => void;
  onFlip: () => void;
  onEject: () => void;
}

/**
 * The side has ended and the player is paused. Nothing plays until the
 * listener acts. Flipping is the first action; any side can be put on instead,
 * with no confirmation because nothing is playing.
 */
export function RunoutView({ snapshot, sides, onChooseSide, onFlip, onEject }: RunoutViewProps) {
  const target = snapshot.has_next_side ? flipTarget(sides, snapshot) : null;

  return (
    <>
      <p role="status">Nothing more will play until you act.</p>
      {snapshot.has_next_side ? (
        <button type="button" className="turntable__action" onClick={onFlip}>
          {target?.sameDisc === false ? `Put on side ${target.label}` : "Turn the record over"}
        </button>
      ) : (
        <p>That was the last side.</p>
      )}
      {sides && (
        <SideChooser
          sides={sides}
          current={snapshot.side}
          onChoose={(index) => onChooseSide(index)}
        />
      )}
      <button type="button" className="turntable__action" onClick={onEject}>
        Put back in the sleeve
      </button>
    </>
  );
}
