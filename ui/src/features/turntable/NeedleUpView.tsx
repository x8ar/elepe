import { useEffect, useRef, useState } from "react";

import { formatDuration } from "../shelf/format";
import {
  currentSide,
  sideLabel,
  type AlbumSidesView,
  type NeedleTarget,
  type TurntableSnapshot,
} from "./turntableState";

export interface NeedleUpViewProps {
  snapshot: TurntableSnapshot;
  sides: AlbumSidesView | null;
  onDrop: (target?: NeedleTarget) => void;
  onEject: () => void;
}

/**
 * The needle is lifted. Resuming is one action; jumping to another track of
 * this side takes a deliberate gesture: choosing a track only asks, focus
 * moves to the question, Tab reaches Confirm, Enter confirms, Escape cancels.
 */
export function NeedleUpView({ snapshot, sides, onDrop, onEject }: NeedleUpViewProps) {
  const side = currentSide(sides, snapshot);
  const label = sideLabel(sides, snapshot);
  const [pending, setPending] = useState<number | null>(null);
  const question = useRef<HTMLParagraphElement>(null);
  const trackButtons = useRef<(HTMLButtonElement | null)[]>([]);
  const asking = pending !== null;

  const cancel = () => {
    if (pending !== null) trackButtons.current[pending]?.focus();
    setPending(null);
  };

  // Focus lands on the question, not on Confirm, so Enter pressed twice never skips.
  useEffect(() => {
    if (pending !== null) question.current?.focus();
  }, [pending]);

  // Escape cancels from anywhere while asking. The capture phase keeps it from
  // also reaching handlers such as the one that closes a sleeve.
  useEffect(() => {
    if (!asking) return;
    const onEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      event.preventDefault();
      cancel();
    };
    document.addEventListener("keydown", onEscape, true);
    return () => document.removeEventListener("keydown", onEscape, true);
  });

  const target = side && pending !== null ? side.tracks[pending] : undefined;

  return (
    <>
      {side && snapshot.side_ms !== null && (
        <p>{`The needle is up at ${formatDuration(snapshot.side_ms)} of ${formatDuration(side.duration_ms)}.`}</p>
      )}
      <button type="button" className="turntable__action" onClick={() => onDrop()}>
        Resume
      </button>
      {side && (
        <>
          <h3 className="turntable__subheading">Choose a track on side {label}</h3>
          <ol className="turntable__tracks" aria-label={`Tracks on side ${label}`}>
            {side.tracks.map((track, index) => (
              <li key={index}>
                <button
                  type="button"
                  ref={(element) => {
                    trackButtons.current[index] = element;
                  }}
                  onClick={() => setPending(index)}
                >
                  <span>{track.title}</span>{" "}
                  <span className="turntable__time">{formatDuration(track.duration_ms)}</span>
                  {index === snapshot.track && <span> (the needle was here)</span>}
                </button>
              </li>
            ))}
          </ol>
        </>
      )}
      {target && pending !== null && (
        <div role="group" aria-label="Confirm the jump" className="turntable__confirm">
          <p ref={question} tabIndex={-1}>
            Jump to “{target.title}” on side {label}? The needle will land at the start of that
            track.
          </p>
          <button
            type="button"
            className="turntable__action"
            onClick={() => onDrop({ side: snapshot.side ?? 0, track: pending })}
          >
            Confirm
          </button>
          <button type="button" className="turntable__action" onClick={cancel}>
            Cancel
          </button>
        </div>
      )}
      <button type="button" className="turntable__action" onClick={onEject}>
        Put back in the sleeve
      </button>
    </>
  );
}
