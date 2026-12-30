import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";

import type { LostSession } from "../auth/authState";
import { Display } from "../../components/Display";
import { FitLine } from "../../components/FitLine";
import { FocusRing } from "../../components/FocusRing";
import { placed } from "../../components/placed";
import { isEscapePress } from "../window/escape";
import { useTextMetrics } from "../window/TextMetricsContext";
import { ActionsSlot } from "./Actions";
import { CuedView } from "./CuedView";
import { DropLiftKey, type Transport } from "./DropLiftKey";
import { displayPlacement, displayRows } from "./displayLayout";
import {
  displayLine,
  CONNECT_FIRST_TEXT,
  IDLE_TEXT,
  isError,
  LIFT_FIRST_DESCRIPTION,
  LIFT_FIRST_TEXT,
  LOADING_TEXT,
  spoken,
  titleLine,
  type PhaseLine,
  type TitleRecord,
} from "./displayLine";
import { NeedleUpView } from "./NeedleUpView";
import { PlateGlass } from "./PlateGlass";
import { sideClock, spokenClock } from "./plateCounter";
import { PlayingView } from "./PlayingView";
import { RunoutActions, RunoutSpoken } from "./RunoutView";
import type { RecordState } from "./useShownRecord";
import { linesFor, type LineLevel } from "./motion/sleeveSteps";
import { useKeyPulse } from "./motion/useKeyPulse";
import { useSleevePull } from "./motion/useSleevePull";
import { useSleeveLines } from "./useSleeveLines";
import { HINT_MS, useTimedHint } from "./useTimedHint";
import type { PaletteSource } from "./label/coverPalette";
import { actionsRect, bayCover, layers, sleeveCard } from "./scene/layout";
import { SleeveBack } from "./SleeveBack";
import { SleeveFlap } from "./SleeveFlap";
import {
  currentSide,
  sideLabel,
  type FaultCode,
  type TurntableViewState,
} from "./turntableState";
import "./turntable.css";

export interface TurntableViewProps {
  state: TurntableViewState;
  /** The current time on the clock the store stamps snapshots with. */
  now: number;
  /** Lowers the needle where it was lifted, or at the cued track. */
  onDrop: () => void | Promise<unknown>;
  onChooseSide: (side: number) => void;
  onChooseTrack: (track: number) => void;
  /** Shows an album on Spotify, in the browser, from the back of its sleeve. */
  onOpenSpotify?: (albumId: string) => Promise<void>;
  onLift: () => void | Promise<unknown>;
  onFlip: () => void;
  /** Puts the record back. The promise of the command, if it returns it, is what the wait of the lines listens to. */
  onEject: () => void | Promise<unknown>;
  /**
   * Tells whether the back of the sleeve is at rest over the panel area, from the
   * last step of the pull-out until the close motion starts: what it covers (the
   * scene's arm layers) is not drawn meanwhile.
   */
  onSleeveRest?: (atRest: boolean) => void;
  /**
   * Tells whether the sleeve is out of the bay: from the first step of the pull-out
   * until the put-back has reached the bay. The bay is empty meanwhile.
   */
  onSleeveOut?: (out: boolean) => void;
  /** Tells the level of the lines behind the sleeve back (`useSleeveLines`). */
  onSleeveLines?: (level: LineLevel) => void;
  /** Replaces the app's cover palette source (tests). */
  paletteSource?: PaletteSource;
  /** The volume fader, placed on the chassis. */
  fader?: ReactNode;
  /** Why the last volume request failed, if it did; it is told in the display's second row. */
  volumeFault?: FaultCode | null;
  /**
   * The record the deck is drawn for (R3-3): the one on the platter and, through an eject, the one that has just left
   * (`useShownRecord`). The strip's keys, the plate's counter and the Drop key come from it; the display, the heading,
   * the spoken clock, the live regions, the bay's button and every `inert` come from `state`. Without it the deck is
   * drawn for `state`.
   */
  shown?: RecordState | null;
  /**
   * A load, an eject or a disc change is running (R3-8): the Drop key, the keys of the strip and the sleeve in the bay
   * are `aria-disabled` and do nothing for as long, so nothing on the deck cuts or restarts the trip. Not `busy`, which a
   * drop or a lift also is.
   */
  tripping?: boolean;
  /**
   * The settings panel is over the device. The turntable is inert then already (the app's `main`); what it adds is to
   * stop drawing what sticks out beside the panel: the strip, and the shadow of the sleeve's back.
   */
  settingsOpen?: boolean;
  /** Whether the session has been checked and is not connected: an empty platter then says to connect first. */
  connectFirst?: boolean;
  /** How the connection was lost, or null; with a record on, the display says it above everything else. */
  lost?: LostSession | null;
}

/** What row 2 says while Drop, Resume or Lift is out, the moment the key is pressed (G3 F26). */
const LOWERING = "Lowering the needle…";
const LIFTING = "Lifting the needle…";

/** What the area shows in the heading and in the focus key for each state. */
export function headingFor(state: TurntableViewState): { text: string; key: string } {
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

/** The second row when nothing is wrong: the phase in words. The clock is on the plate (R2-D4). */
function phaseFor(state: TurntableViewState, heading: string, connectFirst: boolean): PhaseLine {
  switch (state.kind) {
    case "loading":
      return { text: LOADING_TEXT };
    case "idle":
      return { text: connectFirst ? CONNECT_FIRST_TEXT : IDLE_TEXT };
    default:
      return { text: heading };
  }
}

/** A refused action, or a turntable that failed or stopped, worded for the second row. */
function noticeFor(state: TurntableViewState): string | null {
  switch (state.kind) {
    case "stopped":
      return `${state.message} Restart Elepé to use the turntable again.`;
    case "error":
      return state.message;
    case "idle":
    case "record":
      return state.notice?.message ?? null;
    default:
      return null;
  }
}

/** The turntable's fault: of the record on the platter, or what outlasted it. */
function faultFor(state: TurntableViewState): FaultCode | null {
  switch (state.kind) {
    case "idle":
      return state.fault ?? null;
    case "record":
      return state.snapshot.fault;
    default:
      return null;
  }
}

/** The record the first row is about, if one is on the platter. */
function recordFor(state: TurntableViewState): TitleRecord | null {
  if (state.kind !== "record") return null;
  const { snapshot, sides } = state;
  const side = currentSide(sides, snapshot);
  const track = side && snapshot.track !== null ? side.tracks[snapshot.track] : undefined;
  const playing =
    snapshot.phase !== "playing"
      ? null
      : (track?.title ?? (snapshot.track === null ? "…" : `track ${snapshot.track + 1}`));
  return { album: sides ? { title: sides.title, artists: sides.artists } : null, playing };
}

/**
 * What only a listener who cannot see the display needs of the record on the platter: what plays and what the run-out
 * says. It is the display's part and is never drawn from the kept record.
 */
function RecordBody({
  state,
  ...props
}: Omit<TurntableViewProps, "state"> & { state: RecordState }) {
  const { snapshot, sides, at } = state;
  switch (snapshot.phase) {
    case "playing":
      return (
        <PlayingView snapshot={snapshot} sides={sides} at={at} now={props.now} />
      );
    case "runout":
      return <RunoutSpoken snapshot={snapshot} />;
    default:
      return null;
  }
}

/**
 * The keys of the strip for a record view (R3-3), which is also the record that is leaving: no text of the display and
 * no live region. While it is only kept (`live` false) the strip is inert and a press sends nothing, in the page as well
 * as for a browser that honours `inert`. During a trip (`tripping`) the keys are `aria-disabled` and send nothing either.
 */
function RecordKeys({
  state,
  live,
  tripping = false,
  onFlip,
  onEject,
}: Pick<TurntableViewProps, "onFlip" | "onEject" | "tripping"> & { state: RecordState; live: boolean }) {
  const { snapshot, sides } = state;
  const [flip, eject] = live && !tripping ? [onFlip, onEject] : [() => undefined, () => undefined];
  switch (snapshot.phase) {
    case "playing":
      return null;
    case "needle_up":
      return <NeedleUpView onEject={eject} disabled={tripping} />;
    case "runout":
      return <RunoutActions snapshot={snapshot} sides={sides} onFlip={flip} onEject={eject} disabled={tripping} />;
    default:
      return <CuedView onEject={eject} disabled={tripping} />;
  }
}

/**
 * What the Drop/Lift key on the chassis does in a state, with the words it is
 * named by: drop the needle on a cued record, lift it while it plays, resume
 * after a lift. Nothing else has a transport (no record, or the side has run out).
 */
function transportFor(state: TurntableViewState, props: TurntableViewProps): Transport | null {
  if (state.kind !== "record") return null;
  switch (state.snapshot.phase) {
    case "cued":
      return { label: "Drop the needle", pending: LOWERING, run: props.onDrop };
    case "playing":
      return { label: "Lift the needle", pending: LIFTING, run: props.onLift };
    case "needle_up":
      return { label: "Resume", pending: LOWERING, run: props.onDrop };
    default:
      return null;
  }
}

/**
 * What each state adds beside its two rows: the keys of the strip, and what only
 * a listener who cannot see them needs. A turntable that failed has no key here:
 * the strip is under the shelf panel then, so its Try again is in that panel.
 */
function Body(props: TurntableViewProps): ReactNode {
  const { state } = props;
  return state.kind === "record" ? <RecordBody {...props} state={state} /> : null;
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
    // The Drop key stays focusable through an eject (R3-8): if it has the focus it keeps it.
    const onDropKey = document.activeElement?.matches(".drop-lift") === true;
    if (!first && !(state.kind !== "record" && onDropKey)) headingRef.current?.focus();
  }, [heading.key, state.kind]);

  const record = state.kind === "record" ? state : null;
  // The deck (strip, counter, Drop key) is drawn for the record that is leaving as well; nothing else is.
  const shown = props.shown === undefined ? record : props.shown;
  const [slot, setSlot] = useState<HTMLElement | null>(null);

  // The display holds two rows. At 1x a line of the smallest crisp size cannot
  // fit its row, so a long text is clipped with an ellipsis instead of moving.
  const { scale, metrics } = useTextMetrics();
  const clip = scale === 1;
  const rows = displayRows(metrics);
  const at = displayPlacement(metrics);
  // The command of the Drop/Lift key takes about two seconds to answer: while it is out the second row
  // says what is being done, from the press itself, and the cue goes when the command settles.
  const [pending, setPending] = useState<string | null>(null);
  const transport = transportFor(shown ?? state, props);
  const activate = transport && {
    ...transport,
    run: () => {
      const outcome = transport.run();
      if (outcome instanceof Promise) {
        setPending(transport.pending);
        const done = () => setPending(null);
        outcome.then(done, done);
      }
    },
  };
  // A press on the bay while a side plays cannot open the sleeve: row 2 says what to do first (R2-D7),
  // for 3 s, and it goes with the phase it was asked in.
  const [hint, showHint, clearHint] = useTimedHint(HINT_MS);
  const [pulsing, pulse] = useKeyPulse();
  useEffect(() => {
    clearHint();
  }, [heading.key, clearHint]);
  const phase = phaseFor(state, heading.text, props.connectFirst === true);
  // What a listener who cannot see the plate is told, once, after the heading: not a live region.
  const clock = spokenClock(sideClock(state, props.now));
  const line = displayLine({
    lost: record ? props.lost : null,
    fault: faultFor(state),
    volumeFault: props.volumeFault ?? null,
    notice: noticeFor(state),
    hint,
    phase: pending ? { ...phase, text: pending } : phase,
  });
  // The heading is the second row while it has nothing to give way to; otherwise
  // it stays in the page, out of sight, as the place focus lands.
  const headingShown = line.kind === "phase" && record !== null && pending === null;

  // The sleeve in the bay opens the back of the sleeve while nothing plays. While a side plays the
  // bay is still there, `aria-disabled`, and a press says to lift the needle first (R2-D7). It is
  // open for one phase and side only: any change of either returns it to the bay.
  const sides = record?.sides ?? null;
  const offered = record !== null && sides !== null;
  const playing = record?.snapshot.phase === "playing";
  const available = offered && !playing;
  // During a trip the bay does nothing, and says nothing: the sleeve is part of what is moving.
  const tripping = props.tripping === true;
  const hintId = useId();
  const [openFor, setOpenFor] = useState<string | null>(null);
  if (openFor !== null && !(available && openFor === heading.key)) setOpenFor(null);
  // The pull-out plays when the sleeve opens and backwards, from the step it has
  // reached, when it closes. The dialog is mounted from the first step, so Escape
  // and Close act at once; while the sleeve moves the box is what is drawn.
  const pullStep = useSleevePull(openFor !== null, bayCover, sleeveCard);
  const bay = useRef<HTMLButtonElement>(null);
  // Focus goes back to the bay once it is no longer inert, so after the commit and not in the click.
  const refocus = useRef(false);
  const closeSleeve = () => {
    refocus.current = true;
    setOpenFor(null);
  };
  useLayoutEffect(() => {
    if (openFor !== null || !refocus.current) return;
    refocus.current = false;
    bay.current?.focus();
  }, [openFor]);
  // Escape closes the sleeve, or reverses the pull-out, wherever focus is, body
  // included. Inside the dialog its own handler acts first and stops the event.
  const wanted = openFor !== null;
  useEffect(() => {
    if (!wanted) return;
    const onEscape = (event: KeyboardEvent) => {
      if (!isEscapePress(event)) return;
      event.preventDefault();
      refocus.current = true;
      setOpenFor(null);
    };
    document.addEventListener("keydown", onEscape);
    return () => document.removeEventListener("keydown", onEscape);
  }, [wanted]);
  // The back is at rest once the pull-out reaches its last step and until the
  // close motion starts (the layout effect runs before that first step is drawn).
  const sleeveAtRest = available && openFor !== null && pullStep === null;
  const { onSleeveRest } = props;
  useLayoutEffect(() => {
    onSleeveRest?.(sleeveAtRest);
  }, [sleeveAtRest, onSleeveRest]);
  const sleeveOut = available && (openFor !== null || pullStep !== null);
  // "Put back" pressed while the sleeve is on its way to the bay waits for it: an eject takes the cover from the bay, so
  // at once it would cut the put-back. Opening the sleeve again, or the record leaving, takes the request back. The
  // lines wait for the eject's own, and for those of a change of disc.
  const { level: lines, putBack } = useSleeveLines({
    step: linesFor(pullStep?.index ?? null, sleeveOut),
    sleeveOut,
    wanted,
    onPlatter: record !== null,
    shown: shown !== null,
    tripping,
    onEject: props.onEject,
  });
  // Told before the paint, so the sleeve and its lines change in one frame.
  const { onSleeveLines } = props;
  useLayoutEffect(() => {
    onSleeveLines?.(lines);
  }, [lines, onSleeveLines]);
  const { onSleeveOut } = props;
  useLayoutEffect(() => {
    onSleeveOut?.(sleeveOut);
  }, [sleeveOut, onSleeveOut]);
  // The shelf and history panels (a platter with no record) and the back of the
  // sleeve cover the strip: it is not drawn, and it is inert for as long as any panel is over it.
  // Settings leaves it uncovered by one column, where its keys' outline would show, so it is not drawn then either.
  const stripHidden = shown === null || sleeveAtRest || props.settingsOpen === true;

  return (
    <section
      className="turntable"
      aria-labelledby="turntable-heading"
      data-state={heading.key}
      data-settings={props.settingsOpen || undefined}
    >
      <ActionsSlot.Provider value={slot}>
        {/* The primary action comes first in the tab order, before the strip's keys. */}
        <DropLiftKey transport={activate} inert={openFor !== null} pulsing={pulsing} disabled={tripping} />
        <div
          className="turntable__actions placed"
          style={{ ...placed(actionsRect), ...(stripHidden ? { visibility: "hidden" } : null) }}
          ref={setSlot}
          inert={record === null || openFor !== null}
        />
        {shown !== null && (
          <RecordKeys
            state={shown}
            live={record !== null}
            tripping={tripping}
            onFlip={props.onFlip}
            onEject={putBack}
          />
        )}
        <Display
          inert={openFor !== null}
          style={
            {
              "--progress-height": rows.progress,
              "--row-x": at.x,
              "--row-w": at.w,
              "--title-y": at.title,
              "--line-y": at.line,
              "--progress-y": at.progress,
            } as CSSProperties
          }
        >
          <div className="display__row turntable__title">
            <FitLine
              mode="always"
              clip={clip}
              error={"title" in line && isError(line)}
              text={"title" in line ? line.title : titleLine(heading.text, recordFor(state))}
            />
          </div>
          <div className="display__row turntable__line">
            <h2
              id="turntable-heading"
              className={headingShown ? "turntable__heading" : "sr-only"}
              ref={headingRef}
              tabIndex={-1}
            >
              {headingShown ? <FitLine mode="always" clip={clip} text={heading.text} /> : heading.text}
            </h2>
            {line.kind === "phase" && clock && <span className="sr-only">{clock}</span>}
            {line.kind !== "phase" && (
              <p role={line.urgent ? "alert" : "status"} className="sr-only">
                {spoken(line)}
              </p>
            )}
            {pending !== null && line.kind === "phase" && (
              <p role="status" className="sr-only">
                {pending}
              </p>
            )}
            {state.kind === "loading" && (
              <p role="status" className="sr-only">
                {line.kind === "phase" ? line.text : ""}
              </p>
            )}
            {!headingShown && <FitLine mode="always" clip={clip} error={isError(line)} text={line.text} />}
          </div>
          <Body {...props} />
        </Display>
        <PlateGlass state={shown ?? state} now={props.now} />
        {/* The shelf panel covers the deck down to row 295 while there is no record (R3-7), so the fader is the one
            control left under it: inert there, and while the sleeve back is out. The Drop key is not in this box. */}
        <div className="turntable__fader" inert={record === null || openFor !== null}>
          {props.fader}
        </div>
        {offered && (
          <FocusRing rect={layers.bay}>
            <button
              ref={bay}
              type="button"
              inert={openFor !== null}
              className="sleeve-bay"
              aria-haspopup="dialog"
              aria-expanded={openFor !== null}
              aria-disabled={playing || tripping ? true : undefined}
              aria-describedby={playing ? hintId : undefined}
              onClick={() => {
                if (tripping) return;
                if (!playing) return setOpenFor(heading.key);
                showHint(LIFT_FIRST_TEXT);
                pulse();
              }}
            >
              <span className="sr-only">Open the back of the sleeve</span>
            </button>
            {playing && (
              <span id={hintId} className="sr-only">
                {LIFT_FIRST_DESCRIPTION}
              </span>
            )}
          </FocusRing>
        )}
        {available && pullStep !== null && (
          <SleeveFlap
            step={pullStep}
            imageUrl={sides?.image_url ?? null}
            onClick={openFor !== null ? closeSleeve : undefined}
          />
        )}
        {available && openFor !== null && (
          <SleeveBack
            moving={pullStep !== null}
            source={props.paletteSource}
            snapshot={record.snapshot}
            sides={sides}
            onChooseSide={props.onChooseSide}
            onChooseTrack={props.onChooseTrack}
            onClose={closeSleeve}
            onOpenSpotify={props.onOpenSpotify}
          />
        )}
      </ActionsSlot.Provider>
    </section>
  );
}
