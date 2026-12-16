import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from "react";

import { FitLine } from "../../components/FitLine";
import { PixelButton } from "../../components/PixelButton";
import { placed } from "../../components/placed";
import { panelRects, type Rect } from "../turntable/scene/layout";
import { useTextMetrics } from "../window/TextMetricsContext";
import { PANEL_EDGE } from "../window/textMetrics";
import { PANEL_INNER_HEIGHT } from "../history/historyPaging";
import { crateLayout, PANEL_INNER_WIDTH } from "./crateLayout";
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
}

/**
 * The covers asked for ahead of a flip, kept so the browser holds them decoded: the
 * page that slides in is a new element, and a cover that is not there yet draws
 * as an empty frame (G3 F20).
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
 * How long the flip mark stays when the browser tells nothing (reduced motion, or the panel hidden before the slide
 * began): the slide is 333 ms, so a mark older than this is stale and must not replay it when the panel is shown again.
 */
const FLIP_MARK_MS = 400;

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
 * that CSS places absolutely from `crateLayout` (R3-7), top to bottom: the announce
 * line, the sleeves behind the cover (up to two, none behind the last album), the
 * cover (a square sized from the text metrics), the ledge under it, the flip keys
 * with History and Try again, the key that puts the album on the turntable, and a
 * status line that has its own place even when empty, so showing or clearing it
 * moves nothing. The album on show is announced politely as "Album 3 of 24: title,
 * artist". The flip slides the page in whole pixels (instantly under reduced
 * motion, see `shelf.css`).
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
}: CrateViewProps) {
  const { metrics } = useTextMetrics();
  const layout = crateLayout(metrics);
  const { cover } = layout;
  const [direction, setDirection] = useState<"next" | "previous">("next");
  const index = Math.min(Math.max(wanted, 0), albums.length - 1);
  // The slide is for a flip (R3-5): the page it flips to carries `data-flip` until the slide ends. An album changed
  // from outside (a trip's return) is another index, so it has no mark and plays nothing.
  const [flip, setFlip] = useState<{ to: number } | null>(null);
  const flipping = flip !== null && flip.to === index;
  const album = albums[index]!;
  const artists = album.artists.join(", ");
  const page = useRef<HTMLSpanElement>(null);
  const announcement = `Album ${index + 1} of ${albums.length}: ${album.title}, ${artists}`;
  const behind = sleevesBehind(albums.length - 1 - index);
  const line = (y: number, h: number) => inBox({ x: ORIGIN.x, y, w: PANEL_INNER_WIDTH, h });

  // The covers either side of the one on show are ready before the key is pressed.
  useEffect(() => {
    warm(albums[index - 1]?.image_url ?? null);
    warm(albums[index + 1]?.image_url ?? null);
  }, [albums, index]);

  // The mark goes when the slide ends or is cancelled (the browser cancels it when the panel is hidden), and by itself
  // after the slide if the browser says nothing.
  useEffect(() => {
    const el = page.current;
    if (!flipping || el === null) return;
    const clear = () => setFlip(null);
    el.addEventListener("animationend", clear);
    el.addEventListener("animationcancel", clear);
    const timer = setTimeout(clear, FLIP_MARK_MS);
    return () => {
      el.removeEventListener("animationend", clear);
      el.removeEventListener("animationcancel", clear);
      clearTimeout(timer);
    };
  }, [flipping, album.id]);

  const flipTo = (target: number) => {
    const next = Math.min(albums.length - 1, Math.max(0, target));
    if (next === index) return;
    setDirection(next > index ? "next" : "previous");
    setFlip({ to: next });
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
      <div className="crate__announce placed" style={line(layout.announceY, metrics.line)}>
        <FitLine mode="always" text={announcement} />
      </div>
      {/* The sleeves behind, the farther first so the nearer lies over it; both lie under the cover. */}
      {behind >= 2 && <span className="crate__behind placed" data-depth="2" aria-hidden="true" style={inBox(layout.behind[1])} />}
      {behind >= 1 && <span className="crate__behind placed" data-depth="1" aria-hidden="true" style={inBox(layout.behind[0])} />}
      <button
        type="button"
        className="sleeve-button crate__cover placed"
        style={inBox(layout.button)}
        aria-label={`Open the sleeve of ${album.title}`}
        onClick={() => onOpen(album.id)}
        ref={register(album.id)}
      >
        {/* The page is what slides, and it is keyed by album: the button stays mounted, so focus stays on it. */}
        <span className="crate__page" key={album.id} ref={page} data-direction={direction} data-flip={flipping ? "" : undefined}>
          {album.image_url && (
            <img className="sleeve-button__cover" src={album.image_url} alt="" decoding="sync" />
          )}
          <span className="sleeve-button__title">{album.title}</span>
          <span className="sleeve-button__artists">{artists}</span>
          <span className="sleeve-button__tracks">{tracks(album.total_tracks)}</span>
        </span>
      </button>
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
          <PixelButton onClick={() => onPutOnTurntable(album.id)}>Put on the turntable</PixelButton>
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
