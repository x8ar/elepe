import { useEffect, useRef, type CSSProperties } from "react";

import "./auth.css";
import { ErrorText } from "../../components/ErrorText";
import { PixelButton } from "../../components/PixelButton";
import { PANEL_INNER_HEIGHT } from "../history/historyPaging";
import { isEscapePress } from "../window/escape";
import { ClientIdBox } from "./ClientIdBox";
import { CopiedNote, CopySlip, PageHeading } from "./GuideView";
import { pageFor, type Screen, type ScreenKey } from "./screenFor";
import { SpotifySketch } from "./SpotifySketch";

export interface AuthViewProps {
  /** What shows, or null once connected. */
  screen: Screen | null;
  /** What is in the box. */
  text: string;
  onType: (text: string) => void;
  /** A key of the page was pressed: what it does. */
  onKey: (does: ScreenKey["does"]) => void;
}

/**
 * The Spotify session gate. Presentational: it renders a page and reports intents
 * through callbacks, and never talks to the backend itself. It takes the place
 * of the shelf in the panel (`data-gate`), as tall as it, with a heading, its
 * text and what goes with it, a row of keys under them and a bottom row for what
 * leaves and what goes on. A connected session draws nothing here: the account name and "Log
 * out" live in the settings panel only.
 */
export function AuthView({ screen, text, onType, onKey }: AuthViewProps) {
  const page = screen && pageFor(screen);
  // What makes it another page: its heading, or its number among the steps.
  const heading = page ? `${page.heading} ${page.step ?? ""}` : null;
  const headingRef = useRef<HTMLHeadingElement>(null);
  const sectionRef = useRef<HTMLElement>(null);
  const previous = useRef(heading);
  const keyNames = [...(page?.keys ?? []), ...(page?.second ?? [])].map(({ label }) => label).join();

  // The key that was just used usually disappears with the page. Moving focus to
  // the new heading keeps keyboard and screen reader users in place instead of
  // dropping them at the top of the window.
  useEffect(() => {
    if (previous.current !== heading) {
      previous.current = heading;
      // Behind the settings panel the device is inert and takes no focus.
      if (!headingRef.current?.closest("[inert]")) headingRef.current?.focus();
    }
  }, [heading]);

  // A page that stays can change its keys, as a browser that did not open does. If the one with focus is gone, the
  // heading takes it.
  const previousKeys = useRef(keyNames);
  useEffect(() => {
    if (previousKeys.current === keyNames) return;
    previousKeys.current = keyNames;
    if (document.activeElement === document.body && !headingRef.current?.closest("[inert]")) {
      headingRef.current?.focus();
    }
  }, [keyNames]);

  // Escape does what Back does, wherever focus is. It never cancels a connection, which has no Back. Settings, over this
  // page, takes its Escape before this hears it.
  const leaves = page?.foot?.left?.does === "back";
  useEffect(() => {
    if (!leaves) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (!isEscapePress(event) || sectionRef.current?.closest("[inert], [hidden]")) return;
      event.preventDefault();
      onKey("back");
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [leaves, onKey]);

  if (!screen || !page) return null;
  const button = ({ label, does, main }: ScreenKey) => (
    <PixelButton key={label} data-main={main} onClick={() => onKey(does)}>
      {label}
    </PixelButton>
  );
  // "Copied" stands beside the Copy key, or under the row when another key shares it. It is there, empty, before the
  // copy, so that a screen reader hears it arrive.
  const copied = page.copy && <CopiedNote copied={page.copied} />;
  const alone = page.keys?.length === 1;
  return (
    <section
      ref={sectionRef}
      className="auth"
      aria-labelledby="auth-heading"
      data-state={screen.kind}
      data-gate="true"
      style={{ "--panel-h": PANEL_INNER_HEIGHT } as CSSProperties}
    >
      <PageHeading
        ref={headingRef}
        id="auth-heading"
        heading={page.heading}
        logo={page.logo}
        step={page.step}
        of={page.of}
      />
      {/* A node per page, so that what an alert says is told once, when it appears. */}
      <p
        key={page.heading + page.body + (page.again ?? "")}
        className={page.band ? "auth__body auth__alert" : "auth__body"}
        role={page.announce ?? undefined}
      >
        {page.announce === "alert" ? <ErrorText>{page.body}</ErrorText> : page.body}
      </p>
      {page.note && <p className="auth__body">{page.note}</p>}
      {page.copy && <CopySlip rows={page.copy} />}
      {page.box && <ClientIdBox value={text} onChange={onType} onConnect={() => onKey("connect")} />}
      {page.keys && (
        <div className="auth__row">
          {page.keys.map(button)}
          {alone && copied}
        </div>
      )}
      {page.second && <div className="auth__row">{page.second.map(button)}</div>}
      {!alone && copied}
      {page.lit && <SpotifySketch lit={page.lit} />}
      {page.foot && (
        <div className="auth__foot">
          <div>{page.foot.left && button(page.foot.left)}</div>
          <div>{page.foot.right?.map(button)}</div>
        </div>
      )}
    </section>
  );
}
