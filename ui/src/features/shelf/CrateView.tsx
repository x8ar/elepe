import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from "react";

import { FitLine } from "../../components/FitLine";
import { PixelButton } from "../../components/PixelButton";
import { placed } from "../../components/placed";
import type { UseMotionOptions } from "../turntable/motion/useMotion";
import { panelRects, type Rect } from "../turntable/scene/layout";
import { useTextMetrics } from "../window/TextMetricsContext";
import { PANEL_EDGE } from "../window/textMetrics";
import { PANEL_INNER_HEIGHT } from "../history/historyPaging";
import { crateLayout, PANEL_INNER_WIDTH } from "./crateLayout";
import { useCrateFlip, type CrateFlipRequest } from "./useCrateFlip";
import type { ShelfAlbum } from "./shelfState";

/** What the status line says, and how it is announced (`alert` interrupts, `status` is polite). */
export interface CrateStatus {
  text: string;
  role: "status" | "alert";
}

export interface CrateViewProps {
  albums: ShelfAlbum[];
  /**
   * The album on show: the crate is controlled (R3-6), so a trip can start on, and an eject end on, the album of the
   * platter whatever the listener had flipped to. The shelf store owns it. An index past the end is the last album.
   */
  index: number;
  /** Asks to show the album at an index (a flip key, an arrow key, Home or End). */
  onFlipTo: (index: number) => void;
  /** Opens the sleeve of the album on show. */
  onOpen: (albumId: string) => void;
  /** Puts the album on show on the turntable; the action is offered only when given. */
  onPutOnTurntable?: (albumId: string) => void;
  /** Remembers the sleeve button so focus can return to it when the sleeve closes. */
  register: (id: string) => (element: HTMLButtonElement | null) => void;
  /** Keys that join the first key row after the flip keys (the App-owned History key). */
  keys?: ReactNode;
  /** The refreshing, stale or problem line; the status line is reserved even when there is none. */
  status?: CrateStatus | null;
  /** Asks for the shelf again; given, "Try again" joins the first key row. */
  onRetry?: () => void;
  /** The clock and the reduced-motion switch of the flip; tests turn them by hand. Defaults to the scene's own. */
  motion?: UseMotionOptions;
}

/**
 * The covers asked for ahead of a flip, kept so the browser holds them decoded: both
 * sleeves of a flip are new elements, and a cover that is not there yet draws as an
 * empty frame (G3 F20). The album on show and its neighbours are asked for as soon as it
 * is shown, so a flip by `<` or `>` has both its covers. One that is not warm (a jump by
 * Home or End, or a press before the neighbours were asked for) is asked for at the press:
 * the flip does not wait for it, and until it arrives its sleeve shows the `shade` face
 * of the button, with the other sleeve still drawn, so the crate is never empty.
 */
const warmed = new Map<string, HTMLImageElement>();

function warm(url: string | null): void {
  if (url === null || warmed.has(url)) return;
  const image = new Image();
  image.src = url;
  void image.decode?.().catch(() => undefined);
  warmed.set(url, image);
}

/**
 * The crate's own box is the panel's inner box, so a rect of the layout, which is on the device, is placed by CSS less
 * that box's corner.
 */
const ORIGIN = { x: panelRects.shelf.x + PANEL_EDGE, y: panelRects.shelf.y + PANEL_EDGE };
const inBox = (rect: Rect) => placed({ ...rect, x: rect.x - ORIGIN.x, y: rect.y - ORIGIN.y });

/** The sleeves behind the cover on show: none behind the last album, one behind the one before it, otherwise two (R3-7). */
const sleevesBehind = (albumsAfter: number) => Math.min(2, albumsAfter);

const tracks = (count: number) => `${count} ${count === 1 ? "track" : "tracks"}`;

/**
 * The shelf as a crate to dig through: one large cover at a time, flipped with
 * the previous and next keys or the arrow keys, Home and End. Every part is a box
 * that CSS places absolutely from `crateLayout` (R3-7), top to bottom: the counter, the
 * title and the artists (three lines, each a `FitLine` of its own, R3-9), the sleeves behind the cover (up to two, none behind the last album), the
 * cover (a square sized from the text metrics), the ledge under it, the flip keys
 * with History and Try again, the key that puts the album on the turntable, and a
 * status line that has its own place even when empty, so showing or clearing it
 * moves nothing. The album on show is announced politely, once, as one sentence
 * ("Album 3 of 24: title, artist"); the three lines are not live. A flip is one sleeve passing over the other (see `crateFlip`), six ticks on
 * the shared clock, and the final frame at once under reduced motion.
 */
export function CrateView({
  albums,
  index: wanted,
  onFlipTo,
  onOpen,
  onPutOnTurntable,
  register,
  keys,
  status,
  onRetry,
  motion,
}: CrateViewProps) {
  const { metrics } = useTextMetrics();
  const layout = crateLayout(metrics);
  const { cover } = layout;
  const index = Math.min(Math.max(wanted, 0), albums.length - 1);
  // The flip (R2-D1): a press asks for one, and a step hook on the shared clock plays its six frames. The request is
  // only valid while the crate is on the album it went to: one changed from outside (a trip's return) has no flip.
  const [asked, setAsked] = useState<CrateFlipRequest | null>(null);
  const request = asked !== null && asked.to === index ? asked : null;
  const run = useCrateFlip(request, layout.picture.w, motion);
  // The album the crate is on, or is going to from the press on: what the cover opens and the turntable key puts on, so a
  // quick press never takes the album the flip leaves.
  const target = albums[index]!;
  // The album whose title is on show: the one the flip leaves until its last frame, then the one it goes to.
  const inRange = (i: number) => Math.min(Math.max(i, 0), albums.length - 1);
  const shownIndex = run === null ? index : inRange(run.frame.title === "leaving" ? run.from : run.to);
  // The cover in the button is the one that does not move: the arriving album's in a "next" flip, the leaving one's in a
  // "previous" one. The sleeve that moves is the other.
  const underIndex = run === null ? index : inRange(run.frame.under === "arriving" ? run.to : run.from);
  const movingIndex = run === null ? null : inRange(run.frame.moving === "arriving" ? run.to : run.from);
  const album = albums[shownIndex]!;
  const under = albums[underIndex]!;
  const moving = movingIndex === null ? null : albums[movingIndex]!;
  const artists = album.artists.join(", ");
  const counter = `Album ${shownIndex + 1} of ${albums.length}`;
  const announcement = `${counter}: ${album.title}, ${artists}`;
  const behind = sleevesBehind(albums.length - 1 - shownIndex);
  const line = (y: number, h: number) => inBox({ x: ORIGIN.x, y, w: PANEL_INNER_WIDTH, h });
  const seq = useRef(0);

  // Both covers of a flip are ready before the key is pressed: the one on show, whose sleeve is a new element in the
  // flip, and the ones either side of it.
  useEffect(() => {
    warm(albums[index]?.image_url ?? null);
    warm(albums[index - 1]?.image_url ?? null);
    warm(albums[index + 1]?.image_url ?? null);
  }, [albums, index]);

  const flipTo = (target: number) => {
    const next = Math.min(albums.length - 1, Math.max(0, target));
    if (next === index) return;
    // A cover that is not warm yet (a jump by Home or End, or a press before the neighbours were asked for) is asked for now.
    warm(albums[next]?.image_url ?? null);
    seq.current += 1;
    setAsked({ from: index, to: next, seq: seq.current });
    onFlipTo(next);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const target =
      event.key === "ArrowRight" || event.key === "ArrowDown"
        ? index + 1
        : event.key === "ArrowLeft" || event.key === "ArrowUp"
          ? index - 1
          : event.key === "Home"
            ? 0
            : event.key === "End"
              ? albums.length - 1
              : null;
    if (target === null) return;
    event.preventDefault();
    flipTo(target);
  };

  return (
    <div
      className="crate"
      role="group"
      aria-label="Crate"
      onKeyDown={onKeyDown}
      style={
        {
          "--crate-h": PANEL_INNER_HEIGHT,
          "--crate-cover": cover,
          "--crate-line": metrics.line,
          "--crate-key": metrics.key,
        } as CSSProperties
      }
    >
      <p className="sr-only" aria-live="polite" aria-atomic="true">
        {announcement}
      </p>
      {/* The three lines over the cover change together with the shown album, on the last frame of a flip. Each one moves
          only when it does not fit by itself. The live region above is the one sentence for assistive technology. */}
      <div className="crate__counter placed" style={line(layout.linesY[0], metrics.line)}>
        <FitLine mode="always" text={counter} />
      </div>
      <div className="crate__title placed" style={line(layout.linesY[1], metrics.line)}>
        <FitLine mode="always" text={album.title} />
      </div>
      <div className="crate__artists placed" style={line(layout.linesY[2], metrics.line)}>
        <FitLine mode="always" text={artists} />
      </div>
      {/* The sleeves behind, the farther first so the nearer lies over it; both lie under the cover. */}
      {behind >= 2 && <span className="crate__behind placed" data-depth="2" aria-hidden="true" style={inBox(layout.behind[1])} />}
      {behind >= 1 && <span className="crate__behind placed" data-depth="1" aria-hidden="true" style={inBox(layout.behind[0])} />}
      <button
        type="button"
        className="sleeve-button crate__cover placed"
        style={inBox(layout.button)}
        aria-label={`Open the sleeve of ${target.title}`}
        onClick={() => onOpen(target.id)}
        ref={register(target.id)}
      >
        {/* The cover that does not move. It is keyed by album, and the button stays mounted, so focus stays on it. */}
        <span className="crate__page" key={under.id}>
          {under.image_url && (
            <img className="sleeve-button__cover" src={under.image_url} alt="" decoding="sync" />
          )}
          <span className="sleeve-button__title">{album.title}</span>
          <span className="sleeve-button__artists">{artists}</span>
          <span className="sleeve-button__tracks">{tracks(album.total_tracks)}</span>
        </span>
      </button>
      {/* The sleeve that moves (R2-D1): a box of the button's size, in a clip that ends at the ledge's top row, and drawn
          before the ledge, so it goes behind the lip. It drops or rises by its top only, whole art pixels at a time. */}
      {run !== null && moving !== null && (
        <div className="crate__lip placed" aria-hidden="true" style={inBox({ ...layout.button, h: layout.button.h + 1 })}>
          <div className="crate__sleeve" style={{ "--drop": run.frame.drop } as CSSProperties}>
            {moving.image_url && (
              <img className="sleeve-button__cover" src={moving.image_url} alt="" decoding="sync" />
            )}
          </div>
        </div>
      )}
      <div className="crate__ledge placed" aria-hidden="true" style={inBox(layout.ledge)} />
      <div className="crate__keys placed" style={line(layout.keyRowsY[0], metrics.key)}>
        <PixelButton aria-label="Previous album" onClick={() => flipTo(index - 1)} aria-disabled={index === 0}>
          &lt;
        </PixelButton>
        <PixelButton
          aria-label="Next album"
          onClick={() => flipTo(index + 1)}
          aria-disabled={index === albums.length - 1}
        >
          &gt;
        </PixelButton>
        {keys}
        {onRetry && <PixelButton onClick={onRetry}>Try again</PixelButton>}
      </div>
      <div className="crate__keys placed" style={line(layout.keyRowsY[1], metrics.key)}>
        {onPutOnTurntable && (
          <PixelButton onClick={() => onPutOnTurntable(target.id)}>Put on the turntable</PixelButton>
        )}
      </div>
      <div className="crate__status placed" style={line(layout.statusY, metrics.line)}>
        {status && (
          <>
            <p role={status.role} className="sr-only">
              {status.text}
            </p>
            <FitLine mode="always" text={status.text} />
          </>
        )}
      </div>
    </div>
  );
}
