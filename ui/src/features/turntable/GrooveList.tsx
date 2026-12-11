import { FitLine } from "../../components/FitLine";
import { formatDuration } from "../shelf/format";
import type { SideView } from "./turntableState";

export interface GrooveListProps {
  side: SideView;
  /** The track the needle is cued at, or was lifted from. */
  current: number | null;
  /** Reports the track pressed, and the button, so a caller can return focus to it. */
  onChoose: (index: number, trigger: HTMLButtonElement) => void;
  /** The tracks of a page, from `start` up to `end`; every track when not given. */
  range?: { start: number; end: number };
}

/**
 * The tracks of the side on the platter, in order, as a row of grooves the
 * needle can be cued at. It never lists another side: reaching one is the
 * side chooser's job. A track is one entry, its title on one line that ends in
 * an ellipsis when it does not fit (the key is the line) and its length beside.
 */
export function GrooveList({ side, current, onChoose, range }: GrooveListProps) {
  const start = range?.start ?? 0;
  const shown = side.tracks.slice(start, range?.end);
  return (
    <div className="turntable__choose">
      <h3 className="turntable__subheading">
        <FitLine mode="always" text={`Choose a track on side ${side.label}`} />
      </h3>
      <ol className="turntable__tracks" aria-label={`Tracks on side ${side.label}`}>
        {shown.map((track, offset) => {
          const index = start + offset;
          return (
            <li key={index}>
              <button
                type="button"
                aria-current={index === current ? "true" : undefined}
                onClick={(event) => onChoose(index, event.currentTarget)}
              >
                <FitLine mode="focus" clip text={track.title} />
                <span className="turntable__time">{formatDuration(track.duration_ms)}</span>
              </button>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
