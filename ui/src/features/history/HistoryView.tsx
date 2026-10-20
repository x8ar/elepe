import type { ReactNode } from "react";

import type { HeardAlbumEntry, HistoryViewState, PlayEntry, Problem } from "./historyState";
import "./history.css";
import { PixelButton } from "../../components/PixelButton";

export interface HistoryViewProps {
  state: HistoryViewState;
  /** Asks for the history again after a failure. */
  onRetry: () => void;
}

/** A failure and, when trying again can help, the way to do it. */
function Failure({ problem, onRetry }: { problem: Problem; onRetry: () => void }) {
  return (
    <>
      <p role="alert">{problem.message}</p>
      {problem.retryable && (
        <PixelButton className="history__action" onClick={onRetry}>
          Try again
        </PixelButton>
      )}
    </>
  );
}

/** One list of the history; `empty` is said instead when there is nothing to list. */
function Entries({
  id,
  heading,
  empty,
  children,
}: {
  id: string;
  heading: string;
  empty: string;
  children: ReactNode[];
}) {
  return (
    <div className="history__group">
      <h3 id={id} className="history__subheading">
        {heading}
      </h3>
      {children.length === 0 ? (
        <p>{empty}</p>
      ) : (
        <ul className="history__list" aria-labelledby={id}>
          {children}
        </ul>
      )}
    </div>
  );
}

/** An album or a track: what it is, who made it and when. */
function Entry({ entry }: { entry: HeardAlbumEntry | PlayEntry }) {
  return (
    <li className="history__item">
      <span className="history__title">{entry.title}</span>
      {entry.artists !== "" && <span className="history__artists">{entry.artists}</span>}
      <time className="history__when" dateTime={entry.at}>
        {entry.when}
      </time>
    </li>
  );
}

function Body({ state, onRetry }: HistoryViewProps) {
  switch (state.kind) {
    case "loading":
      return <p role="status">Loading your history…</p>;
    case "empty":
      return (
        <p>
          Nothing has been played yet. Albums you hear in full and the tracks you play will appear
          here.
        </p>
      );
    case "unavailable":
      return <Failure problem={state} onRetry={onRetry} />;
    case "ready":
      return (
        <>
          {state.problem && <Failure problem={state.problem} onRetry={onRetry} />}
          <Entries
            id="history-albums-heading"
            heading="Heard in full"
            empty="No album has been heard in full yet."
          >
            {state.albums.map((entry) => (
              <Entry key={entry.key} entry={entry} />
            ))}
          </Entries>
          <Entries
            id="history-plays-heading"
            heading="Recently played"
            empty="No track has been played lately."
          >
            {state.plays.map((entry) => (
              <Entry key={entry.key} entry={entry} />
            ))}
          </Entries>
        </>
      );
  }
}

/**
 * The listening history: the albums heard in full and the tracks played
 * lately. Presentational: it renders states and reports intents through
 * callbacks, and never talks to the backend itself.
 */
export function HistoryView({ state, onRetry }: HistoryViewProps) {
  return (
    <section className="history" aria-labelledby="history-heading" data-state={state.kind}>
      <h2 id="history-heading" className="history__heading">
        Listening history
      </h2>
      <Body state={state} onRetry={onRetry} />
    </section>
  );
}
