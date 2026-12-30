import { useEffect, useRef, type ReactNode } from "react";

import { CrateView, type CrateStatus } from "./CrateView";
import { SleeveView } from "./SleeveView";
import type { ShelfViewState, SleeveState } from "./shelfState";
import type { ShownAlbum } from "./shelfStore";
import "./shelf.css";
import { ErrorText } from "../../components/ErrorText";
import { PixelButton } from "../../components/PixelButton";

export interface ShelfViewProps {
  state: ShelfViewState;
  sleeve: SleeveState;
  /** The album on show in the crate, or null for the first (R3-6). */
  shown?: ShownAlbum | null;
  /** Asks to show the album at an index in the crate. */
  onFlipTo?: (index: number) => void;
  /** Asks for the shelf again after a failure. */
  onRefresh: () => void;
  /** Opens a sleeve to see its sides. */
  onOpen: (albumId: string) => void;
  onCloseSleeve: () => void;
  /** Puts an album on the turntable, from its open sleeve. */
  onPutOnTurntable?: (albumId: string) => void;
  /** Shows an album on Spotify, in the browser, from its open sleeve. */
  onOpenSpotify?: (albumId: string) => Promise<void>;
  /** Keys that sit with the crate's flip keys (the App-owned History key). */
  keys?: ReactNode;
  /**
   * Asks again for something else that failed (the turntable). It shares the
   * one Try again key of the panel: the shelf's own comes first while the shelf
   * has a problem, and this one takes its place after.
   */
  onRetryOther?: () => void;
}

interface BodyProps
  extends Pick<
    ShelfViewProps,
    "state" | "onRefresh" | "onOpen" | "onPutOnTurntable" | "keys" | "onRetryOther"
  > {
  index: number;
  onFlipTo: (index: number) => void;
  /** Remembers a sleeve button so focus can return to it. */
  register: (id: string) => (element: HTMLButtonElement | null) => void;
}

/** The status of a stored shelf while the quota pause holds its refresh back. One row that does not move. */
export const PAUSED_STATUS_TEXT = "Saved shelf, not refreshed.";
/** What an empty shelf says instead while the pause holds its refresh back. A paragraph, so it wraps. */
export const PAUSED_EMPTY_TEXT = "Spotify is not answering more requests for now. Open Elepé later to fill your shelf.";

/** The refreshing, stale or problem line of a shelf that has something to show. */
function statusOf(state: Extract<ShelfViewState, { kind: "shelf" }>): CrateStatus | null {
  // A quota pause is nothing the listener has to act on: it is said quietly, not as an alert.
  if (state.problem?.paused) return { text: PAUSED_STATUS_TEXT, role: "status" };
  if (state.problem) return { text: state.problem.message, role: "alert" };
  if (state.refreshing) return { text: "Refreshing your shelf…", role: "status" };
  if (state.stale) {
    return { text: "Showing your saved shelf. It has not been refreshed yet.", role: "status" };
  }
  return null;
}

function Body({ state, index, onFlipTo, onRefresh, onRetryOther, onOpen, onPutOnTurntable, keys, register }: BodyProps) {
  // Without a crate to hold it, the key sits on a row of its own under the message.
  const aside = keys ? <div className="shelf__keys">{keys}</div> : null;
  switch (state.kind) {
    case "loading":
      return (
        <>
          <p role="status">Loading your shelf…</p>
          {aside}
        </>
      );
    case "logged_out":
      return (
        <>
          <p>Log in to Spotify to see your shelf.</p>
          {aside}
        </>
      );
    case "error": {
      const onRetry = state.retryable ? onRefresh : onRetryOther;
      return (
        <>
          <p role="alert">
            <ErrorText>{state.message}</ErrorText>
          </p>
          {onRetry && (
            <PixelButton className="shelf__action" onClick={onRetry}>
              Try again
            </PixelButton>
          )}
          {aside}
        </>
      );
    }
    case "shelf": {
      const status = statusOf(state);
      const onRetry = state.problem?.retryable ? onRefresh : onRetryOther;
      if (state.albums.length > 0) {
        return (
          <CrateView
            albums={state.albums}
            index={index}
            onFlipTo={onFlipTo}
            onOpen={onOpen}
            onPutOnTurntable={onPutOnTurntable}
            register={register}
            keys={keys}
            status={status}
            onRetry={onRetry}
          />
        );
      }
      // With nothing to show, a quota pause is one paragraph in place of the status and the empty copy.
      const paused = state.problem?.paused === true;
      return (
        <>
          {status && !paused && (
            <p role={status.role}>
              {status.role === "alert" ? <ErrorText>{status.text}</ErrorText> : status.text}
            </p>
          )}
          {onRetry && (
            <PixelButton className="shelf__action" onClick={onRetry}>
              Try again
            </PixelButton>
          )}
          {paused ? (
            <p role="status">{PAUSED_EMPTY_TEXT}</p>
          ) : (
            <p>Your shelf is empty. Save an album in Spotify and it will appear here.</p>
          )}
          {aside}
        </>
      );
    }
  }
}

/**
 * The shelf: one sleeve per saved album. Presentational: it renders states and
 * reports intents through callbacks, and never talks to the backend itself. An
 * open sleeve replaces the crate in the same area; the crate stays mounted,
 * hidden, so closing the sleeve finds it as it was.
 */
export function ShelfView({
  state,
  sleeve,
  shown = null,
  onFlipTo = () => undefined,
  onRefresh,
  onOpen,
  onCloseSleeve,
  onPutOnTurntable,
  onOpenSpotify,
  keys,
  onRetryOther,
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
      <h2 id="shelf-heading" className="sr-only">
        Your shelf
      </h2>
      <div hidden={sleeve.kind !== "closed"}>
        <Body
          state={state}
          index={shown?.index ?? 0}
          onFlipTo={onFlipTo}
          onRefresh={onRefresh}
          onRetryOther={onRetryOther}
          onOpen={(id) => {
            opener.current = id;
            onOpen(id);
          }}
          // The open sleeve has its own action, which knows whether the sides can be played.
          onPutOnTurntable={sleeve.kind === "closed" ? onPutOnTurntable : undefined}
          keys={keys}
          register={register}
        />
      </div>
      <SleeveView
        state={sleeve}
        onClose={onCloseSleeve}
        onPutOnTurntable={onPutOnTurntable}
        onOpenSpotify={onOpenSpotify}
      />
    </section>
  );
}
