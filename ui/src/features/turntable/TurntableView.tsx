import { useEffect, useRef, useState, type ReactNode } from "react";

import { Display } from "../../components/Display";
import { FocusRing } from "../../components/FocusRing";
import { PixelButton } from "../../components/PixelButton";
import { placed } from "../../components/placed";
import { Actions, ActionsSlot } from "./Actions";
import { CuedView } from "./CuedView";
import { NeedleUpView } from "./NeedleUpView";
import { PlayingView } from "./PlayingView";
import { RunoutView } from "./RunoutView";
import { actionsRect, layers } from "./scene/layout";
import { SleeveBack } from "./SleeveBack";
import { describeFault, sideLabel, type TurntableViewState } from "./turntableState";
import "./turntable.css";

export interface TurntableViewProps {
  state: TurntableViewState;
  /** The current time on the clock the store stamps snapshots with. */
  now: number;
  /** Lowers the needle where it was lifted, or at the cued track. */
  onDrop: () => void;
  onChooseSide: (side: number) => void;
  onChooseTrack: (track: number) => void;
  onLift: () => void;
  onFlip: () => void;
  onEject: () => void;
  /** Asks the backend for the turntable again after a failure. */
  onRetry: () => void;
  /** The volume fader; its notice goes to the actions strip, so it lives inside the slot. */
  fader?: ReactNode;
}

type RecordState = Extract<TurntableViewState, { kind: "record" }>;

/** What the area shows in the heading and in the focus key for each state. */
function headingFor(state: TurntableViewState): { text: string; key: string } {
  switch (state.kind) {
    case "loading":
      return { text: "Turntable", key: "loading" };
    case "idle":
      return { text: "The platter is empty", key: "idle" };
    case "stopped":
      return { text: "The turntable has stopped", key: "stopped" };
    case "error":
      return { text: "Turntable problem", key: "error" };
    case "record": {
      const { snapshot, sides } = state;
      const side = sideLabel(sides, snapshot) ?? "?";
      const key = `${snapshot.phase}:${snapshot.side}`;
      switch (snapshot.phase) {
        case "playing":
          return { text: `Playing side ${side}`, key };
        case "needle_up":
          return { text: `Needle up on side ${side}`, key };
        case "runout":
          return { text: `Side ${side} has run out`, key };
        default:
          return { text: `Side ${side} on the platter`, key };
      }
    }
  }
}

function RecordBody({
  state,
  ...props
}: Omit<TurntableViewProps, "state" | "onRetry"> & { state: RecordState }) {
  const { snapshot, sides, at } = state;
  switch (snapshot.phase) {
    case "playing":
      return (
        <PlayingView
          snapshot={snapshot}
          sides={sides}
          at={at}
          now={props.now}
          onLift={props.onLift}
        />
      );
    case "needle_up":
      return (
        <NeedleUpView snapshot={snapshot} sides={sides} onDrop={props.onDrop} onEject={props.onEject} />
      );
    case "runout":
      return (
        <RunoutView snapshot={snapshot} sides={sides} onFlip={props.onFlip} onEject={props.onEject} />
      );
    default:
      return <CuedView onDrop={props.onDrop} onEject={props.onEject} />;
  }
}

function Body(props: TurntableViewProps): ReactNode {
  const { state } = props;
  switch (state.kind) {
    case "loading":
      return <p role="status">Checking the turntable…</p>;
    case "idle":
      return <p>Nothing is playing. Put a record on the turntable from your shelf.</p>;
    case "stopped":
      return (
        <>
          <p role="alert">{state.message}</p>
          <p>Restart Elepé to use the turntable again.</p>
        </>
      );
    case "error":
      return (
        <>
          <p role="alert">{state.message}</p>
          {state.retryable && (
            <Actions>
              <PixelButton className="turntable__action" onClick={props.onRetry}>
                Try again
              </PixelButton>
            </Actions>
          )}
        </>
      );
    case "record":
      return <RecordBody {...props} state={state} />;
  }
}

/**
 * The turntable: an empty platter, or a record in one of its phases.
 * Presentational: it renders a state and reports intents through callbacks.
 */
export function TurntableView(props: TurntableViewProps) {
  const { state } = props;
  const headingRef = useRef<HTMLHeadingElement>(null);
  const heading = headingFor(state);
  const previousKey = useRef(heading.key);

  // The control that was just used usually disappears with the change. Moving
  // focus to the new heading keeps keyboard and screen reader users in place.
  // The first read finishing is not a change the listener caused.
  useEffect(() => {
    if (previousKey.current === heading.key) return;
    const first = previousKey.current === "loading";
    previousKey.current = heading.key;
    if (!first) headingRef.current?.focus();
  }, [heading.key]);

  const record = state.kind === "record" ? state : null;
  const notice = state.kind === "idle" || state.kind === "record" ? state.notice : null;
  const fault = record?.snapshot.fault ? describeFault(record.snapshot.fault) : null;
  const [slot, setSlot] = useState<HTMLElement | null>(null);

  // The sleeve in the bay opens the back of the sleeve while nothing plays. It is
  // open for one phase and side only: any change of either returns it to the bay.
  const sides = record?.sides ?? null;
  const available = record !== null && sides !== null && record.snapshot.phase !== "playing";
  const [openFor, setOpenFor] = useState<string | null>(null);
  if (openFor !== null && !(available && openFor === heading.key)) setOpenFor(null);
  const bay = useRef<HTMLButtonElement>(null);
  const closeSleeve = () => {
    setOpenFor(null);
    bay.current?.focus();
  };

  return (
    <section className="turntable" aria-labelledby="turntable-heading" data-state={heading.key}>
      <ActionsSlot.Provider value={slot}>
        <div className="turntable__actions placed" style={placed(actionsRect)} ref={setSlot} />
        <Display>
          <h2 id="turntable-heading" className="turntable__heading" ref={headingRef} tabIndex={-1}>
            {heading.text}
          </h2>
          {record &&
            (record.sides ? (
              <p className="turntable__record">
                <span className="turntable__title">{record.sides.title}</span>{" "}
                <span>{record.sides.artists.join(", ")}</span>
              </p>
            ) : (
              <p className="turntable__record">A record is on the platter.</p>
            ))}
          {fault && (
            <div role={fault.urgent ? "alert" : "status"} className="turntable__fault">
              <p>{fault.message}</p>
              <p>{fault.todo}</p>
            </div>
          )}
          {notice && <p role="alert">{notice.message}</p>}
          <Body {...props} />
        </Display>
        {props.fader}
        {available && (
          <FocusRing rect={layers.bay}>
            <button
              ref={bay}
              type="button"
              className="sleeve-bay"
              aria-haspopup="dialog"
              aria-expanded={openFor !== null}
              onClick={() => setOpenFor(heading.key)}
            >
              <span className="sr-only">Open the back of the sleeve</span>
            </button>
          </FocusRing>
        )}
        {available && openFor !== null && (
          <SleeveBack
            snapshot={record.snapshot}
            sides={sides}
            onChooseSide={props.onChooseSide}
            onChooseTrack={props.onChooseTrack}
            onClose={closeSleeve}
          />
        )}
      </ActionsSlot.Provider>
    </section>
  );
}
