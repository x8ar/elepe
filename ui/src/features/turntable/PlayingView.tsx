import { PixelButton } from "../../components/PixelButton";
import { formatDuration } from "../shelf/format";
import { Actions } from "./Actions";
import {
  currentSide,
  estimatePosition,
  sideLabel,
  sideProgress,
  trackAfter,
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
 * A side playing. The track names sit in a polite live region so a change of
 * track is announced; the clock is outside it, so a tick never is.
 */
export function PlayingView({ snapshot, sides, at, now, onLift }: PlayingViewProps) {
  const side = currentSide(sides, snapshot);
  const label = sideLabel(sides, snapshot);
  const current = side && snapshot.track !== null ? side.tracks[snapshot.track] : undefined;
  const next = trackAfter(side, snapshot.track);
  const position = estimatePosition(snapshot, at, now, side?.duration_ms ?? null);

  return (
    <>
      <div aria-live="polite" aria-atomic="true">
        <p>
          Now playing:{" "}
          {current?.title ?? (snapshot.track === null ? "…" : `track ${snapshot.track + 1}`)}
        </p>
        {side && <p>{next ? `Next: ${next.title}` : "Last track on this side"}</p>}
      </div>
      {side && position && (
        <>
          <progress
            aria-label={`Side ${label} progress`}
            max={1}
            value={sideProgress(position.sideMs, side.duration_ms)}
          />
          <p>{`${formatDuration(position.sideMs)} of ${formatDuration(side.duration_ms)}`}</p>
        </>
      )}
      <Actions>
        <PixelButton className="turntable__action" onClick={onLift}>
          Lift the needle
        </PixelButton>
      </Actions>
    </>
  );
}
