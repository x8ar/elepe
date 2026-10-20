import { useState, type KeyboardEvent } from "react";

import { PixelButton } from "../../components/PixelButton";
import type { ShelfAlbum } from "./shelfState";

export interface CrateViewProps {
  albums: ShelfAlbum[];
  /** Opens the sleeve of the album on show. */
  onOpen: (albumId: string) => void;
  /** Puts the album on show on the turntable; the action is offered only when given. */
  onPutOnTurntable?: (albumId: string) => void;
  /** Remembers the sleeve button so focus can return to it when the sleeve closes. */
  register: (id: string) => (element: HTMLButtonElement | null) => void;
}

const tracks = (count: number) => `${count} ${count === 1 ? "track" : "tracks"}`;

/**
 * The shelf as a crate to dig through: one large cover at a time, flipped with
 * the previous and next keys or the arrow keys, Home and End. The album on show
 * is announced politely as "Album 3 of 24: title, artist". The flip slides the
 * page in whole pixels (instantly under reduced motion, see `shelf.css`).
 */
export function CrateView({ albums, onOpen, onPutOnTurntable, register }: CrateViewProps) {
  const [chosen, setChosen] = useState(0);
  const [direction, setDirection] = useState<"next" | "previous">("next");
  const index = Math.min(chosen, albums.length - 1);
  const album = albums[index]!;
  const artists = album.artists.join(", ");

  const flipTo = (target: number) => {
    const next = Math.min(albums.length - 1, Math.max(0, target));
    if (next === index) return;
    setDirection(next > index ? "next" : "previous");
    setChosen(next);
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
    <div className="crate" role="group" aria-label="Crate" onKeyDown={onKeyDown}>
      <p className="crate__announce" aria-live="polite" aria-atomic="true">
        {`Album ${index + 1} of ${albums.length}: ${album.title}, ${artists}`}
      </p>
      <button
        type="button"
        className="sleeve-button crate__cover"
        aria-label={`Open the sleeve of ${album.title}`}
        onClick={() => onOpen(album.id)}
        ref={register(album.id)}
      >
        {/* The page is what slides, and it is keyed by album: the button stays mounted, so focus stays on it. */}
        <span className="crate__page" key={album.id} data-direction={direction}>
          {album.image_url && (
            <img className="sleeve-button__cover" src={album.image_url} alt="" loading="lazy" />
          )}
          <span className="sleeve-button__title">{album.title}</span>
          <span className="sleeve-button__artists">{artists}</span>
          <span className="sleeve-button__tracks">{tracks(album.total_tracks)}</span>
        </span>
      </button>
      <div className="crate__keys">
        <PixelButton onClick={() => flipTo(index - 1)} aria-disabled={index === 0}>
          Previous album
        </PixelButton>
        <PixelButton onClick={() => flipTo(index + 1)} aria-disabled={index === albums.length - 1}>
          Next album
        </PixelButton>
        {onPutOnTurntable && (
          <PixelButton onClick={() => onPutOnTurntable(album.id)}>Put on the turntable</PixelButton>
        )}
      </div>
    </div>
  );
}
