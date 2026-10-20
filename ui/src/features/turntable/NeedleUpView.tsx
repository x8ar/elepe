import { useEffect, useRef, useState } from "react";

import { formatDuration } from "../shelf/format";
import { PixelButton } from "../../components/PixelButton";
import { Actions } from "./Actions";
import { GrooveList } from "./GrooveList";
import { SideChooser } from "./SideChooser";
import {
  currentSide,
  sideLabel,
  type AlbumSidesView,
  type SideView,
  type TurntableSnapshot,
} from "./turntableState";

export interface NeedleUpViewProps {
  snapshot: TurntableSnapshot;
  sides: AlbumSidesView | null;
  onDrop: () => void;
  onChooseSide: (side: number) => void;
  onChooseTrack: (track: number) => void;
  onEject: () => void;
}

/** What the listener pressed and has not confirmed yet. */
type Choice = { kind: "side"; index: number } | { kind: "track"; index: number };

/** The question to ask before a choice that gives up the place on the side. */
function question(
  choice: Choice,
  sides: AlbumSidesView | null,
  side: SideView | null,
  label: string | null,
): string | null {
  const nothingPlays = "Nothing plays until you drop the needle.";
  if (choice.kind === "side") {
    const target = sides?.sides[choice.index];
    return target
      ? `Put side ${target.label} on the platter? You will lose your place on side ${label}. ${nothingPlays}`
      : null;
  }
  const track = side?.tracks[choice.index];
  return track
    ? `Move the needle to “${track.title}” on side ${label}? You will lose your place on this side. ${nothingPlays}`
    : null;
}

/**
 * The needle is lifted. Resuming is one action; putting another side on the
 * platter or cueing another track gives up the place on this side, so it takes
 * a deliberate gesture: pressing only asks, focus moves to the question, Tab
 * reaches Confirm, Enter confirms, Escape cancels. Confirming sends the choice,
 * never a drop.
 */
export function NeedleUpView({
  snapshot,
  sides,
  onDrop,
  onChooseSide,
  onChooseTrack,
  onEject,
}: NeedleUpViewProps) {
  const side = currentSide(sides, snapshot);
  const label = sideLabel(sides, snapshot);
  const [pending, setPending] = useState<Choice | null>(null);
  const asked = pending ? question(pending, sides, side, label) : null;
  const prompt = useRef<HTMLParagraphElement>(null);
  // The button that raised the question, to give focus back when it is cancelled.
  const trigger = useRef<HTMLButtonElement | null>(null);
  const asking = asked !== null;

  const ask = (choice: Choice, button: HTMLButtonElement) => {
    trigger.current = button;
    setPending(choice);
  };

  const cancel = () => {
    trigger.current?.focus();
    setPending(null);
  };

  const confirm = () => {
    if (!pending) return;
    trigger.current?.focus();
    setPending(null);
    if (pending.kind === "side") onChooseSide(pending.index);
    else onChooseTrack(pending.index);
  };

  // Focus lands on the question, not on Confirm, so Enter pressed twice never chooses.
  useEffect(() => {
    if (pending) prompt.current?.focus();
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

  return (
    <>
      {side && snapshot.side_ms !== null && (
        <p>{`The needle is up at ${formatDuration(snapshot.side_ms)} of ${formatDuration(side.duration_ms)}.`}</p>
      )}
      <Actions>
        <PixelButton className="turntable__action" onClick={() => onDrop()}>
          Resume
        </PixelButton>
      </Actions>
      {sides && (
        <SideChooser
          sides={sides}
          current={snapshot.side}
          onChoose={(index, button) => ask({ kind: "side", index }, button)}
        />
      )}
      {side && (
        <GrooveList
          side={side}
          current={snapshot.track}
          onChoose={(index, button) => ask({ kind: "track", index }, button)}
        />
      )}
      {asked && (
        <div role="group" aria-label="Confirm the choice" className="turntable__confirm">
          <p ref={prompt} tabIndex={-1}>
            {asked}
          </p>
          <PixelButton className="turntable__action" onClick={confirm}>
            Confirm
          </PixelButton>
          <PixelButton className="turntable__action" onClick={cancel}>
            Cancel
          </PixelButton>
        </div>
      )}
      <Actions>
        <PixelButton className="turntable__action" onClick={onEject}>
          Put back in the sleeve
        </PixelButton>
      </Actions>
    </>
  );
}
