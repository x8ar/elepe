import { useEffect, useRef, useState, type CSSProperties } from "react";

import { CloseKey } from "../../components/CloseKey";
import { ErrorText } from "../../components/ErrorText";
import { FitLine } from "../../components/FitLine";
import { paginate, type PageGroup } from "../../components/paging";
import { Pager } from "../../components/Pager";
import { PixelButton } from "../../components/PixelButton";
import { SpotifyMark } from "../../components/SpotifyMark";
import { BROWSER_FAILED_TEXT, useSpotifyPage } from "../../components/useSpotifyPage";
import { PANEL_INNER_HEIGHT } from "../history/historyPaging";
import { isEscapePress } from "../window/escape";
import { useTextMetrics } from "../window/TextMetricsContext";
import { SLEEVE_AIR, sleeveCapacity } from "./crateLayout";
import { formatDuration } from "./format";
import type { SleeveState } from "./shelfState";

/** The sides of an open sleeve (views take the type from the state, not from the IPC layer). */
type AlbumSidesView = Extract<SleeveState, { kind: "open" }>["sides"];

export interface SleeveViewProps {
  state: SleeveState;
  onClose: () => void;
  /** Puts the album on the turntable. Without it the sleeve only shows its sides. */
  onPutOnTurntable?: (albumId: string) => void;
  /** Shows the album on Spotify, in the browser. Without it the sleeve has no logo. */
  onOpenSpotify?: (albumId: string) => Promise<void>;
}

/** What a side holds: a track, or the line that says the side is blank. */
type SideRow =
  | { key: string; track: { title: string; duration_ms: number } }
  | { key: string; note: string };

/** The sides as groups of tracks; a blank side is one row that says so. */
function sideGroups(sides: AlbumSidesView): PageGroup<SideRow>[] {
  return sides.sides.map((side) => ({
    key: side.label,
    items: side.blank
      ? [{ key: `${side.label}-blank`, note: `Side ${side.label} is blank.` }]
      : side.tracks.map((track, index) => ({ key: `${side.label}-${index}`, track })),
  }));
}

/** One side's heading and the tracks of it that are on this page. */
function SidePart({ group, sides }: { group: PageGroup<SideRow>; sides: AlbumSidesView }) {
  const side = sides.sides.find((candidate) => candidate.label === group.key)!;
  const headingId = `side-${side.label}`;
  const [first] = group.items;
  return (
    <section className="side" aria-labelledby={headingId}>
      <h4 id={headingId} className="side__heading">
        Side {side.label}
        {!side.blank && (
          <>
            {" "}
            <span className="side__time">{formatDuration(side.duration_ms)}</span>
          </>
        )}
      </h4>
      {first && "note" in first ? (
        <p className="side__blank">{first.note}</p>
      ) : (
        <ol aria-labelledby={headingId} className="side__tracks">
          {group.items.map((row) =>
            "track" in row ? (
              <li key={row.key} className="side__item">
                <FitLine mode="focus" className="side__title" text={row.track.title} />
                <span className="side__time">{formatDuration(row.track.duration_ms)}</span>
              </li>
            ) : null,
          )}
        </ol>
      )}
    </section>
  );
}

/**
 * An open sleeve: the title and the artists as lines, the sides as groups of
 * tracks a page at a time (what a page holds is arithmetic, see `crateLayout`),
 * and one key row: "Close", then "Put it on", side by side from the left edge,
 * under the pager's `<` and `>` (R5-12, which amends R5-11, which reverses R5-1), and
 * Spotify's logo at the right end. The
 * document order follows the row. Keyboard users land on the title when it opens.
 */
function Open({
  sides,
  onClose,
  onPutOnTurntable,
  onOpenSpotify,
}: { sides: AlbumSidesView } & Omit<SleeveViewProps, "state">) {
  const { metrics } = useTextMetrics();
  const titleRef = useRef<HTMLHeadingElement>(null);
  const [page, setPage] = useState(0);
  useEffect(() => titleRef.current?.focus(), []);
  const spotify = useSpotifyPage(sides.album_id, onOpenSpotify);

  const capacity = sleeveCapacity(metrics);
  // A heading costs its line and the air under it; a heading that follows another side on the page, the air above it too.
  const pages = paginate(sideGroups(sides), capacity, {
    heading: metrics.line + SLEEVE_AIR,
    row: metrics.entry,
    groupGap: SLEEVE_AIR,
  });
  const index = Math.max(0, Math.min(page, pages.length - 1));
  const playable = sides.sides.some((side) => !side.blank && side.tracks.length > 0);

  return (
    <section
      className="sleeve sleeve--open"
      aria-labelledby="sleeve-title"
      style={{ "--panel-h": PANEL_INNER_HEIGHT } as CSSProperties}
    >
      <h3 id="sleeve-title" className="sleeve__title" ref={titleRef} tabIndex={-1}>
        <FitLine mode="always" text={sides.title} />
      </h3>
      <p className="sleeve__artists">
        <FitLine
          mode="always"
          error={spotify.failed}
          text={spotify.failed ? BROWSER_FAILED_TEXT : sides.artists.join(", ")}
        />
      </p>
      {spotify.failed && (
        <p role="alert" className="sr-only">
          {BROWSER_FAILED_TEXT}
        </p>
      )}
      <Pager index={index} count={pages.length} onChange={setPage}>
        <div className="sleeve__page">
          {(pages[index] ?? []).map((group) => (
            <SidePart key={group.key} group={group} sides={sides} />
          ))}
        </div>
      </Pager>
      <div className="sleeve__keys">
        <CloseKey name="Close sleeve" onClick={onClose} />
        {onPutOnTurntable && playable && (
          <PixelButton aria-label="Put it on the turntable" onClick={() => onPutOnTurntable(sides.album_id)}>
            Put it on
          </PixelButton>
        )}
        {spotify.open && <SpotifyMark tone="white" onClick={spotify.open} />}
      </div>
    </section>
  );
}

/**
 * One album pressed onto its sides. Presentational: it renders a state and
 * reports the wish to close through a callback.
 */
export function SleeveView({ state, onClose, onPutOnTurntable, onOpenSpotify }: SleeveViewProps) {
  const shown = state.kind !== "closed";

  useEffect(() => {
    if (!shown) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (isEscapePress(event)) onClose();
    };
    document.addEventListener("keydown", closeOnEscape);
    return () => document.removeEventListener("keydown", closeOnEscape);
  }, [shown, onClose]);

  switch (state.kind) {
    case "closed":
      return null;
    case "loading":
      return (
        <p className="sleeve" role="status">
          Opening the sleeve…
        </p>
      );
    case "error":
      return (
        <div className="sleeve">
          <p role="alert">
            <ErrorText>{state.message}</ErrorText>
          </p>
          <CloseKey name="Close sleeve" onClick={onClose} />
        </div>
      );
    case "open":
      return (
        <Open
          key={state.sides.album_id}
          sides={state.sides}
          onClose={onClose}
          onPutOnTurntable={onPutOnTurntable}
          onOpenSpotify={onOpenSpotify}
        />
      );
  }
}
