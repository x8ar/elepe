import { IconKey } from "../../components/IconKey";
import { Actions } from "./Actions";
import {
  currentSide,
  estimatePosition,
  sideLabel,
  sideProgress,
  type AlbumSidesView,
  type TurntableSnapshot,
} from "./turntableState";

export interface PlayingViewProps {
  snapshot: TurntableSnapshot;
  sides: AlbumSidesView | null;
  /** When the snapshot arrived, on the clock `now` uses. */
  at: number;
  now: number;
  onLift: () => void;
}

/**
 * A side playing. The display shows the track and the clock; the track name
 * also sits in a polite live region so a change of track is announced, and the
 * clock is outside it, so a tick never is. The progress bar is the thin one
 * under the two rows.
 */
export function PlayingView({ snapshot, sides, at, now, onLift }: PlayingViewProps) {
  const side = currentSide(sides, snapshot);
  const label = sideLabel(sides, snapshot);
  const current = side && snapshot.track !== null ? side.tracks[snapshot.track] : undefined;
  const position = estimatePosition(snapshot, at, now, side?.duration_ms ?? null);

  return (
    <>
      <p className="sr-only" aria-live="polite" aria-atomic="true">
        Now playing:{" "}
        {current?.title ?? (snapshot.track === null ? "…" : `track ${snapshot.track + 1}`)}
      </p>
      {side && position && (
        <progress
          aria-label={`Side ${label} progress`}
          max={1}
          value={sideProgress(position.sideMs, side.duration_ms)}
        />
      )}
      <Actions>
        <IconKey icon="pause" label="Lift the needle" onClick={onLift} />
      </Actions>
    </>
  );
}
