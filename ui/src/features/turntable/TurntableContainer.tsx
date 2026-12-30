import { useEffect, useLayoutEffect, useState, useSyncExternalStore, type ReactNode } from "react";

import type { LostSession } from "../auth/authState";
import { shelfApi, spotifyPagesApi, turntableApi } from "../../ipc/client";
import { onTurntableState } from "../../ipc/events";
import { crateCoverRect } from "../shelf/crateLayout";
import { useTextMetrics } from "../window/TextMetricsContext";
import type { LineLevel } from "./motion/sleeveSteps";
import { useMotion } from "./motion/useMotion";
import { useRecordReady, type RecordReadyOptions } from "./motion/useRecordReady";
import { FaderContainer } from "./volume/FaderContainer";
import { PanelStage } from "./scene/PanelStage";
import { SceneView } from "./scene/SceneView";
import { SheetsReady } from "./scene/SheetsReady";
import { SleeveLines } from "./scene/SleeveLines";
import { TripOverlay } from "./scene/TripOverlay";
import { TurntableView } from "./TurntableView";
import { useShownRecord } from "./useShownRecord";
import { createTurntableStore, type TurntableStore } from "./turntableStore";
import type { FaultCode, TurntableViewState } from "./turntableState";

/** How often the side progress is redrawn while a side plays. */
const TICK_MS = 1_000;

export interface TurntableContainerProps {
  /** Replaces the default store; the app shares one with the shelf this way. */
  store?: TurntableStore;
  /**
   * Whether a Spotify session is connected (the app knows; the container does
   * not ask). The volume is not read or told about while it is not.
   * Defaults to connected.
   */
  loggedIn?: boolean;
  /**
   * Tells whether the record is still leaving: an eject plays its slide after the
   * state has changed, and the shelf panel shows only when it is over (G3 F6).
   */
  onEjecting?: (ejecting: boolean) => void;
  /** Replaces what a load waits for and the cover palette source (tests). */
  recordData?: RecordReadyOptions;
  /**
   * The shelf panel (the app owns it: the session, the shelf and the history). The container draws it in the panel stage,
   * which hides it whole for a load and brings it back whole for an eject, in the same draw as the overlay (R3-3, R5-7).
   */
  panel?: ReactNode;
  /** The cover the shelf holds for an album, for the bay's and the moving cover before the record's sides are known (R3-5). */
  coverOf?: (albumId: string) => string | null;
  /** Whether the settings panel is over the device; the app owns it. */
  settingsOpen?: boolean;
  /** Whether the session has been checked and is not connected; the app knows. It is not `!loggedIn`, which the check also is. */
  connectFirst?: boolean;
  /** How the connection was lost, or null; the app knows. */
  lost?: LostSession | null;
}

/**
 * The time to estimate the needle position with, on the clock the store
 * stamps snapshots with. It ticks only while `running`: nothing else on the
 * turntable moves, so nothing else needs a timer.
 */
function useClock(running: boolean): number {
  const [now, setNow] = useState(() => performance.now());

  useEffect(() => {
    if (!running) return;
    const tick = setInterval(() => setNow(performance.now()), TICK_MS);
    return () => clearInterval(tick);
  }, [running]);

  return now;
}

/** The album on the platter, `null` for none, `undefined` while the first read is under way. */
function platterOf(state: TurntableViewState): string | null | undefined {
  if (state.kind === "record") return state.snapshot.album_id;
  return state.kind === "idle" ? null : undefined;
}

/**
 * Connects the turntable store to the view. On start it reads the turntable
 * (an idle one on a fresh start: nothing plays) and then follows the state the
 * backend pushes. All Spotify access stays in Rust. The same state feeds the
 * scene art and the motion loop (`useMotion`), which only read it.
 */
export function TurntableContainer({
  store: provided,
  loggedIn = true,
  onEjecting,
  recordData,
  panel,
  coverOf,
  settingsOpen = false,
  connectFirst = false,
  lost = null,
}: TurntableContainerProps) {
  const [store] = useState(
    () => provided ?? createTurntableStore({ ...turntableApi, sides: shelfApi.sides }),
  );
  const state = useSyncExternalStore(store.subscribe, store.getState);
  // The sleeve in the bay: while it is out, the pull-out and the put-back come first, and a
  // load, a flip or a disc change waits for it; a load also waits for its own data.
  const [sleeveOut, setSleeveOut] = useState(false);
  // The lines behind the sleeve back follow the step of the sleeve that is on screen, and wait for an eject's own (the
  // view tells).
  const [lines, setLines] = useState<LineLevel>("none");
  const dataReady = useRecordReady(state, recordData);
  // A load's cover starts, and an eject's ends, on the crate's cover: where it is follows the text metrics (scale and face).
  const { metrics } = useTextMetrics();
  const motion = useMotion(state, { ready: dataReady && !sleeveOut, origin: crateCoverRect(metrics) });
  const busy = useSyncExternalStore(motion.busy.subscribe, motion.busy.get);
  const tripping = useSyncExternalStore(motion.tripping.subscribe, motion.tripping.get);
  // The deck is drawn for the record that is leaving until the engine is quiet: the strip, the counter and the Drop key
  // stay as they were through an eject (R3-3), and the scene and the overlay draw its cover, label and rings.
  const shown = useShownRecord(state, motion.busy);
  const ejecting = busy && state.kind !== "record";
  useLayoutEffect(() => {
    onEjecting?.(ejecting);
  }, [ejecting, onEjecting]);
  const playing = state.kind === "record" && state.snapshot.phase === "playing";
  const now = useClock(playing);
  // The fader tells a failed request here, so the display can say it in its second row.
  const [volumeFault, setVolumeFault] = useState<FaultCode | null>(null);
  // The shelf and history panels cover the arm's area once they are shown, which is
  // when no record is on the platter and the last one has left; the back of the sleeve
  // does at rest (the view tells when).
  const [sleeveAtRest, setSleeveAtRest] = useState(false);

  useEffect(() => {
    // `listen` is asynchronous: if the component goes away first, stop as soon
    // as the subscription exists.
    let active = true;
    let stop: (() => void) | undefined;
    onTurntableState((snapshot) => store.receive(snapshot))
      .then((unlisten) => {
        if (active) stop = unlisten;
        else unlisten();
      })
      .catch(() => {
        // Without the event the turntable still answers its own commands; it
        // just will not notice a runout until it is asked again.
        console.warn("Could not listen for turntable changes.");
      });
    void store.refresh();

    return () => {
      active = false;
      stop?.();
    };
  }, [store]);

  return (
    <>
      <SheetsReady />
      <SceneView
        state={state}
        motion={motion}
        covered={(state.kind !== "record" && !ejecting) || sleeveAtRest}
        bayEmpty={sleeveOut}
        shown={shown}
        coverOf={coverOf}
        source={recordData?.source}
      />
      {/* Between the scene and the view: over the arm, under the sleeve and, by z-index, under the panels. */}
      <SleeveLines motion={motion} level={lines} settingsOpen={settingsOpen} />
      <TurntableView
        state={state}
        now={now}
        onDrop={() => store.dropNeedle()}
        onChooseSide={(side) => void store.chooseSide(side)}
        onChooseTrack={(track) => void store.chooseTrack(track)}
        onOpenSpotify={spotifyPagesApi.openAlbum}
        onLift={() => store.liftNeedle()}
        onFlip={() => void store.flip()}
        onEject={() => store.eject()}
        onSleeveRest={setSleeveAtRest}
        onSleeveOut={setSleeveOut}
        onSleeveLines={setLines}
        fader={
          <FaderContainer
            polled={state.kind === "record" ? state.snapshot.volume : null}
            albumId={platterOf(state)}
            playing={platterOf(state) === undefined ? undefined : playing}
            onFault={setVolumeFault}
            loggedIn={loggedIn}
          />
        }
        volumeFault={volumeFault}
        shown={shown}
        tripping={tripping}
        settingsOpen={settingsOpen}
        connectFirst={connectFirst}
        lost={lost}
      />
      {/* Between the view and the overlay (z 3, under the overlay's 4): the panel cannot be reached while a record is on or an eject runs. */}
      <PanelStage motion={motion} inert={state.kind === "record" || ejecting}>
        {panel}
      </PanelStage>
      <TripOverlay motion={motion} state={state} shown={shown} coverOf={coverOf} source={recordData?.source} />
    </>
  );
}
