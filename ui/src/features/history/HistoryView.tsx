import { useMemo, useState, type CSSProperties } from "react";

import { ErrorText } from "../../components/ErrorText";
import { FitLine } from "../../components/FitLine";
import { paginate, type PageGroup } from "../../components/paging";
import { Pager } from "../../components/Pager";
import { PixelButton } from "../../components/PixelButton";
import { useTextMetrics } from "../window/TextMetricsContext";
import type { HeardAlbumEntry, HistoryViewState, PlayEntry, Problem } from "./historyState";
import {
  ALBUMS_GROUP,
  firstRowKey,
  historyCapacity,
  historyGroups,
  PANEL_INNER_HEIGHT,
  pageHolding,
  PLAYS_GROUP,
  type HistoryRow,
} from "./historyPaging";
import "./history.css";

export interface HistoryViewProps {
  state: HistoryViewState;
  /** Asks for the history again after a failure. */
  onRetry: () => void;
}

/**
 * A failure and, when trying again can help, the way to do it. With nothing else
 * on the panel the message is block text; over the lists (`line`) it is the one
 * line the page budget reserves, so a long message moves instead of wrapping and
 * pushing the pager out of the panel. The hidden alert says it either way.
 */
function Failure({
  problem,
  onRetry,
  line = false,
}: {
  problem: Problem;
  onRetry: () => void;
  line?: boolean;
}) {
  return (
    <>
      {line ? (
        <>
          <p role="alert" className="sr-only">
            {problem.message}
          </p>
          <FitLine mode="always" error text={problem.message} />
        </>
      ) : (
        <p role="alert">
          <ErrorText>{problem.message}</ErrorText>
        </p>
      )}
      {problem.retryable && (
        <PixelButton className="history__action" onClick={onRetry}>
          Try again
        </PixelButton>
      )}
    </>
  );
}

/**
 * The width, in whole art pixels, of the time column of a group on a page: its
 * widest short time as it is drawn, from the advance table. A time is drawn with
 * tabular figures (`.device time`); the accessible face has them and Geist Pixel
 * has not, so in Geist Pixel each time would take its own width. With one width
 * for the column the times line up and the titles keep the rest of the row. Each
 * group has its own column: a date ("Oct 8") is not given the room of a play time
 * ("Dec 12 12:27"), which would cut the title of a heard-in-full entry for nothing.
 */
function timeColumn(group: PageGroup<HistoryRow>, width: (text: string) => number): number {
  const times = group.items.flatMap((row) => ("entry" in row ? [row.entry.short] : []));
  return Math.ceil(Math.max(0, ...times.map(width)));
}

/** An album or a track: what it is and who made it on one line, and when it was heard. */
function Entry({ entry, when }: { entry: HeardAlbumEntry | PlayEntry; when: number }) {
  const text = entry.artists === "" ? entry.title : `${entry.title} - ${entry.artists}`;
  return (
    <li className="history__item">
      <FitLine mode="focus" className="history__title" text={text} />
      <time
        className="history__when"
        dateTime={entry.at}
        style={{ "--when": when } as CSSProperties}
      >
        <span aria-hidden="true">{entry.short}</span>
        <span className="sr-only">{entry.when}</span>
      </time>
    </li>
  );
}

const GROUPS = {
  [ALBUMS_GROUP]: { id: "history-albums-heading", heading: "Heard in full" },
  [PLAYS_GROUP]: { id: "history-plays-heading", heading: "Recently played" },
};

const EMPTY = {
  albums: "No album has been heard in full yet.",
  plays: "No track has been played lately.",
};

/** One group's entries on this page, or the line that says it has none. */
function Group({
  group,
  width,
}: {
  group: PageGroup<HistoryRow>;
  width: (text: string) => number;
}) {
  const when = timeColumn(group, width);
  const { id, heading } = GROUPS[group.key as keyof typeof GROUPS];
  const [first] = group.items;
  return (
    <div className="history__group">
      <h3 id={id} className="history__subheading">
        {heading}
      </h3>
      {first && "note" in first ? (
        <p>{first.note}</p>
      ) : (
        <ul className="history__list" aria-labelledby={id}>
          {group.items.map((row) => ("entry" in row ? <Entry key={row.key} entry={row.entry} when={when} /> : null))}
        </ul>
      )}
    </div>
  );
}

/** Names every entry, so a different list of entries can be told from the same one. */
const listKeyOf = (albums: HeardAlbumEntry[], plays: PlayEntry[]) =>
  `${albums.map((entry) => entry.key).join("|")}#${plays.map((entry) => entry.key).join("|")}`;

/**
 * The albums and tracks, a page at a time. What a page holds is arithmetic over
 * the text metrics (`paginate`), never a measurement. The page is remembered
 * as its first entry: new data starts again on page 1, and a new scale or font
 * (a new capacity) shows the page that holds the entry the old one began with.
 */
function Ready({
  albums,
  plays,
  problem,
  onRetry,
}: {
  albums: HeardAlbumEntry[];
  plays: PlayEntry[];
  problem: Problem | null;
  onRetry: () => void;
}) {
  const { metrics } = useTextMetrics();
  const capacity = historyCapacity(metrics, problem);
  const pages = useMemo(
    () =>
      paginate(historyGroups(albums, plays, EMPTY), capacity, {
        heading: metrics.line,
        row: metrics.entry,
      }),
    [albums, plays, capacity, metrics.line, metrics.entry],
  );

  const list = listKeyOf(albums, plays);
  const [place, setPlace] = useState<{ list: string; anchor: string | null }>({
    list,
    anchor: null,
  });
  const index = place.list === list ? pageHolding(pages, place.anchor) : 0;
  const anchor = firstRowKey(pages[index]);
  if (place.list !== list || place.anchor !== anchor) setPlace({ list, anchor });

  return (
    <Pager
      index={index}
      count={pages.length}
      onChange={(next) => setPlace({ list, anchor: firstRowKey(pages[next]) })}
    >
      {problem && <Failure line problem={problem} onRetry={onRetry} />}
      {(pages[index] ?? []).map((group) => (
        <Group key={group.key} group={group} width={metrics.tabularWidth} />
      ))}
    </Pager>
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
        <Ready
          albums={state.albums}
          plays={state.plays}
          problem={state.problem}
          onRetry={onRetry}
        />
      );
  }
}

/**
 * The listening history: the albums heard in full and the tracks played
 * lately, a page at a time (it never scrolls). Presentational: it renders
 * states and reports intents through callbacks, and never talks to the
 * backend itself.
 */
export function HistoryView({ state, onRetry }: HistoryViewProps) {
  const { metrics } = useTextMetrics();
  return (
    <section
      className="history"
      aria-labelledby="history-heading"
      data-state={state.kind}
      style={{ "--panel-h": PANEL_INNER_HEIGHT - metrics.key - metrics.gap } as CSSProperties}
    >
      <h2 id="history-heading" className="history__heading">
        Listening history
      </h2>
      <Body state={state} onRetry={onRetry} />
    </section>
  );
}
