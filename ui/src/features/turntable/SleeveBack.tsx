import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";

import { CloseKey } from "../../components/CloseKey";
import { FitLine } from "../../components/FitLine";
import { paginate } from "../../components/paging";
import { Pager } from "../../components/Pager";
import { PixelButton } from "../../components/PixelButton";
import { Panel } from "../../components/Panel";
import { SpotifyMark } from "../../components/SpotifyMark";
import { BROWSER_FAILED_TEXT, useSpotifyPage } from "../../components/useSpotifyPage";
import { isEscapePress } from "../window/escape";
import { useTextMetrics } from "../window/TextMetricsContext";
import { GrooveList } from "./GrooveList";
import { coverPalette, type PaletteSource } from "./label/coverPalette";
import { useCoverPalette } from "./label/useCoverPalette";
import { CenterLabel } from "./scene/CenterLabel";
import { sleeveCard } from "./scene/layout";
import { SideChooser } from "./SideChooser";
import { bottomRegion, sleeveBackLayout } from "./sleeveBackLayout";
import {
  currentSide,
  type AlbumSidesView,
  type SideView,
  type TurntableSnapshot,
} from "./turntableState";

export interface SleeveBackProps {
  snapshot: TurntableSnapshot;
  sides: AlbumSidesView;
  onChooseSide: (side: number) => void;
  onChooseTrack: (track: number) => void;
  /** Returns the sleeve to the bay, after a choice or when the listener closes it. */
  onClose: () => void;
  /** Shows the album on Spotify, in the browser. Without it the card has no logo. */
  onOpenSpotify?: (albumId: string) => Promise<void>;
  /**
   * The sleeve is still being pulled out or put back, and the moving box is what
   * the listener sees. The dialog is there all the same, so the keyboard and
   * assistive technology reach it from the first step; it is only not drawn.
   */
  moving?: boolean;
  /** Replaces the app's cover palette source (tests). */
  source?: PaletteSource;
}

/** The band's colours while the cover's are not known: three tones of the palette. */
const PLAIN_BAND = ["ink", "shade", "sage"].map((tone) => `var(--elepe-color-${tone})`);

/** What the listener pressed and has not confirmed yet. */
type Choice = { kind: "side"; index: number } | { kind: "track"; index: number };

/**
 * The second row of every question: what is given up. It names no side, so the
 * same row serves a side and a track, and it fits one row of the card at 2x to
 * 4x in both faces (the row that named the side on the platter did not).
 */
export const QUESTION_CONSEQUENCE = "You lose your place.";

/** The first row of the question about a side: it names the side asked for. */
export const sideQuestion = (label: string): string => `Put side ${label} on the platter?`;

/** The two rows of the question to ask before a choice that gives up the place on the side. */
function question(choice: Choice, sides: AlbumSidesView, side: SideView | null): [string, string] | null {
  if (choice.kind === "side") {
    const target = sides.sides[choice.index];
    return target ? [sideQuestion(target.label), QUESTION_CONSEQUENCE] : null;
  }
  const track = side?.tracks[choice.index];
  return track ? [`Move the needle to “${track.title}”?`, QUESTION_CONSEQUENCE] : null;
}

/**
 * The pages of a side's tracks, each as the indexes it holds: as many entries as
 * `capacity` art pixels take at `entry` each, and at least one a page. The side on
 * the platter and the side a question is about are paged the same way.
 */
function trackPagesOf(side: SideView | null, capacity: number, entry: number): number[][] {
  if (!side) return [];
  const track = side.tracks.map((_, index) => index);
  return paginate([{ key: side.label, items: track }], capacity, { heading: 0, row: entry }).map(
    (page) => page[0]?.items ?? [],
  );
}

const FOCUSABLE = "button:not(:disabled), [href], input, select, textarea, [tabindex]:not([tabindex='-1'])";

/**
 * The back of the sleeve, pulled out over the device: the sides grouped by
 * disc and the tracks of the side on the platter. Choosing happens here under
 * the same rules as always. Cued or at the runout nothing plays, so a choice
 * takes effect at once. With the needle up mid-side a choice gives up the
 * place on the side, so it takes a deliberate gesture: pressing only asks,
 * focus moves to the question, Tab reaches Cancel and then Confirm (R5-12),
 * Enter confirms, Escape cancels (a second Escape closes the sleeve). Confirming sends the choice,
 * never a drop. After a choice the sleeve returns to the bay.
 *
 * It is a paper card (variant C): a band of the label colours, a header with the
 * label disc, title and artist, then one side at a time. Nothing scrolls: the
 * side keys show their letters in at most two rows (more discs are paged), the
 * tracks are paged, and the bottom of the dialog is one region reserved at
 * 2L + 2G + K (the page position and the paging keys with Close, or the two
 * static rows of the question and its key row: `<` and `>` when the list shown
 * has more than one page, then Cancel and Confirm, the position only spoken),
 * so asking never moves the list. The question pages the side it is about (the
 * first page of a side asked for, the page reached on the platter for a track).
 *
 * Spotify's logo is printed at the right end of the row of Close; the question takes the whole row,
 * so the logo is not there while it is asked.
 *
 * It is a modal dialog: focus moves into it and Tab stays inside it.
 */
export function SleeveBack({
  snapshot,
  sides,
  onChooseSide,
  onChooseTrack,
  onClose,
  onOpenSpotify,
  moving = false,
  source = coverPalette,
}: SleeveBackProps) {
  const { metrics } = useTextMetrics();
  const spotify = useSpotifyPage(sides.album_id, onOpenSpotify);
  const layout = sleeveBackLayout(sides.sides, metrics);
  const side = currentSide(sides, snapshot);
  const needsConfirmation = snapshot.phase === "needle_up";
  const [pending, setPending] = useState<Choice | null>(null);
  const asked = pending ? question(pending, sides, side) : null;
  const dialog = useRef<HTMLDivElement>(null);
  const prompt = useRef<HTMLParagraphElement>(null);
  // The button that raised the question, to give focus back when it is cancelled.
  const trigger = useRef<HTMLButtonElement | null>(null);
  const asking = asked !== null;
  const palette = useCoverPalette(source, sides.album_id, sides.image_url);
  const band = palette?.colors ?? PLAIN_BAND;
  const current = snapshot.track ?? (needsConfirmation ? null : 0);

  // The side keys and the tracks open on the page that holds the side and the track in use.
  const [sidePage, setSidePage] = useState(() => {
    const disc = snapshot.side === null ? undefined : sides.sides[snapshot.side]?.disc;
    return Math.max(0, layout.pages.findIndex((discs) => disc !== undefined && discs.includes(disc)));
  });
  const trackPages = trackPagesOf(side, layout.capacity, metrics.entry);
  const [trackPage, setTrackPage] = useState(() =>
    Math.max(0, trackPages.findIndex((page) => current !== null && page.includes(current))),
  );
  const sidePageIndex = Math.min(sidePage, layout.pages.length - 1);
  const trackPageIndex = Math.min(trackPage, Math.max(0, trackPages.length - 1));

  // While a change of side is asked, the list shows the side asked for, so the listener sees what
  // is on it before confirming (G3), and the question's own keys page it from the first page. A
  // question about a track pages the side on the platter, and Cancel leaves it on the page reached.
  const previewed = pending?.kind === "side" ? (sides.sides[pending.index] ?? null) : null;
  const previewPages = trackPagesOf(previewed, layout.capacity, metrics.entry);
  const [previewPage, setPreviewPage] = useState(0);
  const paging = previewed
    ? { pages: previewPages, index: Math.min(previewPage, Math.max(0, previewPages.length - 1)), turn: setPreviewPage }
    : { pages: trackPages, index: trackPageIndex, turn: setTrackPage };
  const listedTracks = paging.pages[paging.index];

  const send = (choice: Choice) => {
    if (choice.kind === "side") onChooseSide(choice.index);
    else onChooseTrack(choice.index);
    onClose();
  };

  const choose = (choice: Choice, button: HTMLButtonElement) => {
    if (!needsConfirmation) return send(choice);
    trigger.current = button;
    setPreviewPage(0);
    setPending(choice);
  };

  const cancel = () => {
    trigger.current?.focus();
    setPreviewPage(0);
    setPending(null);
  };

  const confirm = () => {
    if (pending) send(pending);
  };

  // Focus moves into the sleeve when it opens, and onto the question when one is asked,
  // not onto Cancel or Confirm, so Enter pressed twice never chooses.
  useEffect(() => dialog.current?.focus(), []);
  useEffect(() => {
    if (pending) prompt.current?.focus();
  }, [pending]);

  // Escape cancels the question first, from anywhere while asking; the capture
  // phase keeps it from also closing the sleeve.
  useEffect(() => {
    if (!asking) return;
    const onEscape = (event: KeyboardEvent | globalThis.KeyboardEvent) => {
      if (!isEscapePress(event)) return;
      event.stopPropagation();
      event.preventDefault();
      cancel();
    };
    document.addEventListener("keydown", onEscape, true);
    return () => document.removeEventListener("keydown", onEscape, true);
  });

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (isEscapePress(event)) {
      event.stopPropagation();
      onClose();
      return;
    }
    if (event.key !== "Tab" || !dialog.current) return;
    // Tab wraps inside the sleeve instead of leaving it.
    const items = [...dialog.current.querySelectorAll<HTMLElement>(FOCUSABLE)];
    const first = items[0];
    const last = items.at(-1);
    const active = document.activeElement;
    if (!first || !last) return;
    if (event.shiftKey && (active === first || active === dialog.current)) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && active === last) {
      event.preventDefault();
      first.focus();
    }
  };

  const chooser = (show?: number[]) => (
    <SideChooser
      sides={sides}
      current={snapshot.side}
      show={show}
      onChoose={(index, button) => choose({ kind: "side", index }, button)}
    />
  );
  const closeRow = (
    <>
      <CloseKey onClick={onClose} />
      {spotify.open && <SpotifyMark tone="black" onClick={spotify.open} />}
    </>
  );

  return (
    <Panel
      ref={dialog}
      rect={sleeveCard}
      className="sleeve-back"
      role="dialog"
      aria-modal="true"
      aria-label="Back of the sleeve"
      data-moving={moving ? "true" : undefined}
      style={{ "--bottom-height": bottomRegion(metrics) } as CSSProperties}
      tabIndex={-1}
      onKeyDown={onKeyDown}
    >
      <div className="sleeve-back__band" aria-hidden="true">
        {band.map((colour, index) => (
          <i key={index} style={{ background: colour }} />
        ))}
      </div>
      <div className="sleeve-back__header">
        <span className="sleeve-back__disc">
          <CenterLabel albumId={sides.album_id} imageUrl={sides.image_url} source={source} />
        </span>
        <div className="sleeve-back__heading">
          <FitLine mode="focus" clip text={sides.title} />
          {/* The error is wider than the heading at 2x and 4x: it moves, so that it is read whole. */}
          <FitLine
            mode={spotify.failed ? "always" : "focus"}
            clip={!spotify.failed}
            className="sleeve-back__artist"
            error={spotify.failed}
            text={spotify.failed ? BROWSER_FAILED_TEXT : sides.artists.join(", ")}
          />
          {spotify.failed && (
            <p role="alert" className="sr-only">
              {BROWSER_FAILED_TEXT}
            </p>
          )}
        </div>
      </div>
      <div
        className="sleeve-back__sides"
        style={{ "--sides-height": layout.sideRows * metrics.key + (layout.sideRows - 1) * metrics.gap } as CSSProperties}
      >
        {layout.paged ? (
          <Pager index={sidePageIndex} count={layout.pages.length} onChange={setSidePage} noun="sides" inline>
            {chooser(layout.pages[sidePageIndex])}
          </Pager>
        ) : (
          chooser()
        )}
      </div>
      {side && snapshot.phase !== "runout" ? (
        // After a load the needle waits at the start of the side: no track is cued yet.
        <Pager
          index={paging.index}
          count={paging.pages.length}
          onChange={paging.turn}
          stacked
          extra={closeRow}
          footer={
            asked &&
            (({ previous, next, status }) => (
              <div role="group" aria-label="Confirm the choice" className="turntable__confirm">
                <p ref={prompt} tabIndex={-1}>
                  {asked.map((row) => (
                    <FitLine key={row} mode="focus" clip tabStop={false} text={row} />
                  ))}
                </p>
                <div className="turntable__keys">
                  {previous}
                  {next}
                  <PixelButton onClick={cancel}>Cancel</PixelButton>
                  <PixelButton onClick={confirm}>Confirm</PixelButton>
                </div>
                {status}
              </div>
            ))
          }
        >
          <GrooveList
            side={previewed ?? side}
            preview={previewed !== null}
            current={previewed ? null : current}
            range={listedTracks && { start: listedTracks[0]!, end: listedTracks.at(-1)! + 1 }}
            onChoose={(index, button) => choose({ kind: "track", index }, button)}
          />
        </Pager>
      ) : (
        <div className="turntable__keys">{closeRow}</div>
      )}
    </Panel>
  );
}
