import { formatDuration } from "../shelf/format";
import type { SideView } from "./turntableState";

export interface GrooveListProps {
  side: SideView;
  /** The track the needle is cued at, or was lifted from. */
  current: number | null;
  /** Reports the track pressed, and the button, so a caller can return focus to it. */
  onChoose: (index: number, trigger: HTMLButtonElement) => void;
}

/**
 * The tracks of the side on the platter, in order, as a row of grooves the
 * needle can be cued at. It never lists another side: reaching one is the
 * side chooser's job.
 */
export function GrooveList({ side, current, onChoose }: GrooveListProps) {
  return (
    <div className="turntable__choose">
      <h3 className="turntable__subheading">Choose a track on side {side.label}</h3>
      <ol className="turntable__tracks" aria-label={`Tracks on side ${side.label}`}>
        {side.tracks.map((track, index) => (
          <li key={index}>
            <button
              type="button"
              aria-current={index === current ? "true" : undefined}
              onClick={(event) => onChoose(index, event.currentTarget)}
            >
              <span>{track.title}</span>{" "}
              <span className="turntable__time">{formatDuration(track.duration_ms)}</span>
            </button>
          </li>
        ))}
      </ol>
    </div>
  );
}
