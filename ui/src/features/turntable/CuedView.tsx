import { PixelButton } from "../../components/PixelButton";
import { Actions } from "./Actions";
import { GrooveList } from "./GrooveList";
import { SideChooser } from "./SideChooser";
import { currentSide, type AlbumSidesView, type TurntableSnapshot } from "./turntableState";

export interface CuedViewProps {
  snapshot: TurntableSnapshot;
  sides: AlbumSidesView | null;
  onDrop: () => void;
  onChooseSide: (side: number) => void;
  onChooseTrack: (track: number) => void;
  onEject: () => void;
}

/**
 * A record waiting on the platter with the needle up. Nothing is playing, so
 * choosing another side or cueing another track takes effect at once; the
 * listener then drops the needle on purpose.
 */
export function CuedView({
  snapshot,
  sides,
  onDrop,
  onChooseSide,
  onChooseTrack,
  onEject,
}: CuedViewProps) {
  const side = currentSide(sides, snapshot);

  return (
    <>
      <Actions>
        <PixelButton className="turntable__action" onClick={() => onDrop()}>
          Drop the needle
        </PixelButton>
      </Actions>
      {sides && (
        <SideChooser
          sides={sides}
          current={snapshot.side}
          onChoose={(index) => onChooseSide(index)}
        />
      )}
      {side && (
        // After a load the needle waits at the start of the side: no track is cued yet.
        <GrooveList
          side={side}
          current={snapshot.track ?? 0}
          onChoose={(index) => onChooseTrack(index)}
        />
      )}
      <Actions>
        <PixelButton className="turntable__action" onClick={onEject}>
          Put back in the sleeve
        </PixelButton>
      </Actions>
    </>
  );
}
