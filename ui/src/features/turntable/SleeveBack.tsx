import { useEffect, useRef, useState, type KeyboardEvent } from "react";

import { PixelButton } from "../../components/PixelButton";
import { Panel } from "../../components/Panel";
import { GrooveList } from "./GrooveList";
import { layers } from "./scene/layout";
import { SideChooser } from "./SideChooser";
import {
  currentSide,
  sideLabel,
  type AlbumSidesView,
  type SideView,
  type TurntableSnapshot,
} from "./turntableState";

export interface SleeveBackProps {
  snapshot: TurntableSnapshot;
  sides: AlbumSidesView;
  onChooseSide: (side: number) => void;
  onChooseTrack: (track: number) => void;
  /** Returns the sleeve to the bay, after a choice or when the listener closes it. */
  onClose: () => void;
}

/** What the listener pressed and has not confirmed yet. */
type Choice = { kind: "side"; index: number } | { kind: "track"; index: number };

/** The question to ask before a choice that gives up the place on the side. */
function question(
  choice: Choice,
  sides: AlbumSidesView,
  side: SideView | null,
  label: string | null,
): string | null {
  const nothingPlays = "Nothing plays until you drop the needle.";
  if (choice.kind === "side") {
    const target = sides.sides[choice.index];
    return target
      ? `Put side ${target.label} on the platter? You will lose your place on side ${label}. ${nothingPlays}`
      : null;
  }
  const track = side?.tracks[choice.index];
  return track
    ? `Move the needle to “${track.title}” on side ${label}? You will lose your place on this side. ${nothingPlays}`
    : null;
}

const FOCUSABLE = "button:not(:disabled), [href], input, select, textarea, [tabindex]:not([tabindex='-1'])";

/**
 * The back of the sleeve, pulled out over the device: the sides grouped by
 * disc and the tracks of the side on the platter. Choosing happens here under
 * the same rules as always. Cued or at the runout nothing plays, so a choice
 * takes effect at once. With the needle up mid-side a choice gives up the
 * place on the side, so it takes a deliberate gesture: pressing only asks,
 * focus moves to the question, Tab reaches Confirm, Enter confirms, Escape
 * cancels (a second Escape closes the sleeve). Confirming sends the choice,
 * never a drop. After a choice the sleeve returns to the bay.
 *
 * It is a modal dialog: focus moves into it and Tab stays inside it.
 */
export function SleeveBack({ snapshot, sides, onChooseSide, onChooseTrack, onClose }: SleeveBackProps) {
  const side = currentSide(sides, snapshot);
  const label = sideLabel(sides, snapshot);
  const needsConfirmation = snapshot.phase === "needle_up";
  const [pending, setPending] = useState<Choice | null>(null);
  const asked = pending ? question(pending, sides, side, label) : null;
  const dialog = useRef<HTMLDivElement>(null);
  const prompt = useRef<HTMLParagraphElement>(null);
  // The button that raised the question, to give focus back when it is cancelled.
  const trigger = useRef<HTMLButtonElement | null>(null);
  const asking = asked !== null;

  const send = (choice: Choice) => {
    if (choice.kind === "side") onChooseSide(choice.index);
    else onChooseTrack(choice.index);
    onClose();
  };

  const choose = (choice: Choice, button: HTMLButtonElement) => {
    if (!needsConfirmation) return send(choice);
    trigger.current = button;
    setPending(choice);
  };

  const cancel = () => {
    trigger.current?.focus();
    setPending(null);
  };

  const confirm = () => {
    if (pending) send(pending);
  };

  // Focus moves into the sleeve when it opens, and onto the question when one is asked,
  // not onto Confirm, so Enter pressed twice never chooses.
  useEffect(() => dialog.current?.focus(), []);
  useEffect(() => {
    if (pending) prompt.current?.focus();
  }, [pending]);

  // Escape cancels the question first, from anywhere while asking; the capture
  // phase keeps it from also closing the sleeve.
  useEffect(() => {
    if (!asking) return;
    const onEscape = (event: KeyboardEvent | globalThis.KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      event.preventDefault();
      cancel();
    };
    document.addEventListener("keydown", onEscape, true);
    return () => document.removeEventListener("keydown", onEscape, true);
  });

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape") {
      event.stopPropagation();
      onClose();
      return;
    }
    if (event.key !== "Tab" || !dialog.current) return;
    // Tab wraps inside the sleeve instead of leaving it.
    const items = [...dialog.current.querySelectorAll<HTMLElement>(FOCUSABLE)];
    const first = items[0];
    const last = items.at(-1);
    const active = document.activeElement;
    if (!first || !last) return;
    if (event.shiftKey && (active === first || active === dialog.current)) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && active === last) {
      event.preventDefault();
      first.focus();
    }
  };

  return (
    <Panel
      ref={dialog}
      rect={layers.sleeveBack}
      className="sleeve-back"
      role="dialog"
      aria-modal="true"
      aria-label="Back of the sleeve"
      tabIndex={-1}
      onKeyDown={onKeyDown}
    >
      <SideChooser
        sides={sides}
        current={snapshot.side}
        onChoose={(index, button) => choose({ kind: "side", index }, button)}
      />
      {side && snapshot.phase !== "runout" && (
        // After a load the needle waits at the start of the side: no track is cued yet.
        <GrooveList
          side={side}
          current={snapshot.track ?? (needsConfirmation ? null : 0)}
          onChoose={(index, button) => choose({ kind: "track", index }, button)}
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
      <PixelButton className="turntable__action" onClick={onClose}>
        Close
      </PixelButton>
    </Panel>
  );
}
