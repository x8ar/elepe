import { useEffect, useRef } from "react";

import { SleeveView } from "./SleeveView";
import type { ShelfAlbum, ShelfViewState, SleeveState } from "./shelfState";
import "./shelf.css";
import { PixelButton } from "../../components/PixelButton";

export interface ShelfViewProps {
  state: ShelfViewState;
  sleeve: SleeveState;
  /** Asks for the shelf again after a failure. */
  onRefresh: () => void;
  /** Opens a sleeve to see its sides. */
  onOpen: (albumId: string) => void;
  onCloseSleeve: () => void;
  /** Puts an album on the turntable, from its open sleeve. */
  onPutOnTurntable?: (albumId: string) => void;
}

const tracks = (count: number) => `${count} ${count === 1 ? "track" : "tracks"}`;

function Sleeve({
  album,
  onOpen,
  register,
}: {
  album: ShelfAlbum;
  onOpen: () => void;
  register: (element: HTMLButtonElement | null) => void;
}) {
  return (
    <li className="shelf__item">
      <button type="button" className="sleeve-button" onClick={onOpen} ref={register}>
        {album.image_url && (
          <img className="sleeve-button__cover" src={album.image_url} alt="" loading="lazy" />
        )}
        <span className="sleeve-button__title">{album.title}</span>
        <span className="sleeve-button__artists">{album.artists.join(", ")}</span>
        <span className="sleeve-button__tracks">{tracks(album.total_tracks)}</span>
      </button>
    </li>
  );
}

interface BodyProps extends Pick<ShelfViewProps, "state" | "onRefresh" | "onOpen"> {
  /** Remembers a sleeve button so focus can return to it. */
  register: (id: string) => (element: HTMLButtonElement | null) => void;
}

function Body({ state, onRefresh, onOpen, register }: BodyProps) {
  switch (state.kind) {
    case "loading":
      return <p role="status">Loading your shelf…</p>;
    case "logged_out":
      return <p>Log in to Spotify to see your shelf.</p>;
    case "error":
      return (
        <>
          <p role="alert">{state.message}</p>
          {state.retryable && (
            <PixelButton className="shelf__action" onClick={onRefresh}>
              Try again
            </PixelButton>
          )}
        </>
      );
    case "shelf":
      return (
        <>
          {state.problem ? (
            <>
              <p role="alert">{state.problem.message}</p>
              {state.problem.retryable && (
                <PixelButton className="shelf__action" onClick={onRefresh}>
                  Try again
                </PixelButton>
              )}
            </>
          ) : state.refreshing ? (
            <p role="status">Refreshing your shelf…</p>
          ) : state.stale ? (
            <p role="status">Showing your saved shelf. It has not been refreshed yet.</p>
          ) : null}
          {state.albums.length === 0 ? (
            <p>Your shelf is empty. Save an album in Spotify and it will appear here.</p>
          ) : (
            <ul className="shelf__list" aria-label="Sleeves">
              {state.albums.map((album) => (
                <Sleeve
                  key={album.id}
                  album={album}
                  onOpen={() => onOpen(album.id)}
                  register={register(album.id)}
                />
              ))}
            </ul>
          )}
        </>
      );
  }
}

/**
 * The shelf: one sleeve per saved album. Presentational: it renders states and
 * reports intents through callbacks, and never talks to the backend itself.
 */
export function ShelfView({
  state,
  sleeve,
  onRefresh,
  onOpen,
  onCloseSleeve,
  onPutOnTurntable,
}: ShelfViewProps) {
  const buttons = useRef(new Map<string, HTMLButtonElement>());
  const opener = useRef<string | null>(null);
  const wasClosed = useRef(sleeve.kind === "closed");

  // When a sleeve closes, put keyboard focus back on the one that was opened.
  useEffect(() => {
    const closed = sleeve.kind === "closed";
    if (closed && !wasClosed.current && opener.current) {
      buttons.current.get(opener.current)?.focus();
    }
    wasClosed.current = closed;
  }, [sleeve.kind]);

  const register = (id: string) => (element: HTMLButtonElement | null) => {
    if (element) buttons.current.set(id, element);
    else buttons.current.delete(id);
  };

  return (
    <section className="shelf" aria-labelledby="shelf-heading" data-state={state.kind}>
      <h2 id="shelf-heading" className="shelf__heading">
        Your shelf
      </h2>
      <Body
        state={state}
        onRefresh={onRefresh}
        onOpen={(id) => {
          opener.current = id;
          onOpen(id);
        }}
        register={register}
      />
      <SleeveView state={sleeve} onClose={onCloseSleeve} onPutOnTurntable={onPutOnTurntable} />
    </section>
  );
}
