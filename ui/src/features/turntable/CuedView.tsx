import { useState } from "react";

import { formatDuration } from "../shelf/format";
import type { AlbumSidesView, NeedleTarget, TurntableSnapshot } from "./turntableState";

export interface CuedViewProps {
  snapshot: TurntableSnapshot;
  sides: AlbumSidesView | null;
  onDrop: (target?: NeedleTarget) => void;
  onEject: () => void;
}

const isPlayable = (side: AlbumSidesView["sides"][number] | undefined) =>
  side !== undefined && !side.blank && side.tracks.length > 0;

/** The side to offer first: the one facing up if it can be played, else the first that can. */
function firstChoice(sides: AlbumSidesView, facing: number | null): number | null {
  if (facing !== null && isPlayable(sides.sides[facing])) return facing;
  const index = sides.sides.findIndex(isPlayable);
  return index === -1 ? null : index;
}

/**
 * A record waiting on the platter with the needle up. The listener picks a
 * side (a blank one cannot be picked) and drops the needle on purpose.
 */
export function CuedView({ snapshot, sides, onDrop, onEject }: CuedViewProps) {
  const [chosen, setChosen] = useState<number | null>(null);
  const selected = sides ? (chosen ?? firstChoice(sides, snapshot.side)) : null;

  return (
    <>
      {sides && (
        <fieldset className="turntable__sides">
          <legend>Choose a side</legend>
          {sides.sides.map((side, index) => (
            <label key={side.label} className="turntable__side">
              <input
                type="radio"
                name="side"
                checked={selected === index}
                disabled={!isPlayable(side)}
                onChange={() => setChosen(index)}
              />
              Side {side.label}, {side.blank ? "blank" : formatDuration(side.duration_ms)}
            </label>
          ))}
        </fieldset>
      )}
      {sides && selected === null ? (
        <p>No side of this record can be played.</p>
      ) : (
        <button
          type="button"
          className="turntable__action"
          onClick={() => (selected === null ? onDrop() : onDrop({ side: selected }))}
        >
          Drop the needle
        </button>
      )}
      <button type="button" className="turntable__action" onClick={onEject}>
        Put back in the sleeve
      </button>
    </>
  );
}
