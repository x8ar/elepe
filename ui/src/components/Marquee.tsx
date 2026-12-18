import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type RefObject,
} from "react";

import { browserScheduler } from "../features/turntable/motion/motionEngine";
import { usePrefersReducedMotion, type Scheduler } from "../features/turntable/motion/useMotion";
import { marqueeOffset, passSteps } from "./marqueeSteps";
import "./marquee.css";

/** How wide a text is and how wide its box is, both in art pixels. */
export interface Measurement {
  content: number;
  box: number;
}

/** The two elements a measure reads: the box and one copy of the text. */
export interface MarqueeElements {
  box: HTMLElement;
  copy: HTMLElement;
}

export type Measure = (elements: MarqueeElements) => Measurement;

/** Reads the real widths and turns them into art pixels with `--px`. */
export const measureDom: Measure = ({ box, copy }) => {
  const px = parseFloat(getComputedStyle(box).getPropertyValue("--px")) || 1;
  return { content: copy.getBoundingClientRect().width / px, box: box.clientWidth / px };
};

/**
 * When the text may move: `always` whenever it overflows, `focus` only while
 * the pointer is over it or it has keyboard focus (an ellipsis shows at rest).
 */
export type MarqueeMode = "always" | "focus";

export interface MarqueeProps {
  /** The full text. It stays the accessible name whatever is shown. */
  text: string;
  mode?: MarqueeMode;
  /** Reads the widths; tests inject fixed numbers because jsdom has no layout. */
  measure?: Measure;
  /** Overrides the system setting (tests, a settings switch). */
  reducedMotion?: boolean;
  /**
   * Shows an ellipsis for a text that does not fit and never moves it (used at
   * 1x, where the display rows cannot hold a line of the smallest crisp size).
   */
  clip?: boolean;
  /** The clock and frame loop the steps follow; tests inject one they turn by hand. */
  scheduler?: Scheduler;
  /**
   * Whether a truncated line is a tab stop (the default). A line inside a key, or in a question
   * where Cancel is the first stop (R5-12), leaves it to the key and still shows its panel on hover.
   */
  tabStop?: boolean;
  className?: string;
}

/** The moving text: two copies, so the second one takes the place of the first. */
function Track({
  text,
  content,
  held,
  scheduler,
  copyRef,
}: {
  text: string;
  content: number;
  held: boolean;
  scheduler: Scheduler;
  copyRef: RefObject<HTMLSpanElement | null>;
}) {
  const steps = passSteps(content);
  const [offset, setOffset] = useState(0);
  /** How long the text has moved, rests included, not counting the time it was held. */
  const elapsed = useRef(0);

  // The offset is read from the clock on each frame, not counted by a timer: a step lands on the
  // first frame at or after its time, so two steps are never closer than one frame to 50 ms (F21).
  useEffect(() => {
    if (held) return;
    const origin = scheduler.now() - elapsed.current;
    let handle = 0;
    const frame = (now: number) => {
      elapsed.current = Math.max(0, now - origin);
      setOffset(marqueeOffset(elapsed.current, steps));
      handle = scheduler.request(frame);
    };
    handle = scheduler.request(frame);
    return () => scheduler.cancel(handle);
  }, [held, steps, scheduler]);

  return (
    <span
      className="marquee__track"
      data-offset={offset}
      style={{ "--marquee-offset": offset, "--marquee-gap": steps - content } as CSSProperties}
    >
      <span className="marquee__copy" ref={copyRef} aria-hidden="true">
        {text}
      </span>
      <span className="marquee__copy" aria-hidden="true">
        {text}
      </span>
    </span>
  );
}

/**
 * A text in a fixed box that moves, in whole art pixels, only when it does not
 * fit: 20 steps a second, resting 1.5 s at the start of each pass. While it
 * moves in `always` mode a key pauses it. The box never grows or scrolls: the
 * text moves inside it. Both copies of the text are `aria-hidden` and the
 * container carries the full text as its name. Under reduced motion, and with
 * `clip`, it never moves: an ellipsis is shown, and the full text appears in a
 * panel while the pointer is over it or it has focus (G3 D6), which is then a
 * tab stop for as long as the text is truncated. A paused line shows a small
 * pause glyph, so the stopped text does not read as a frozen one (G3 D5).
 */
export function Marquee({
  text,
  mode = "always",
  measure = measureDom,
  reducedMotion,
  clip = false,
  scheduler = browserScheduler,
  tabStop = true,
  className,
}: MarqueeProps) {
  const box = useRef<HTMLSpanElement>(null);
  const copy = useRef<HTMLSpanElement>(null);
  const [measured, setMeasured] = useState<Measurement>({ content: 0, box: 0 });
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [held, setHeld] = useState(false);

  const remeasure = useCallback(() => {
    if (!box.current || !copy.current) return;
    const next = measure({ box: box.current, copy: copy.current });
    setMeasured((now) => (now.content === next.content && now.box === next.box ? now : next));
  }, [measure]);

  useLayoutEffect(remeasure, [remeasure, text]);

  // The box changes width with the window scale, and the text with the fonts.
  useEffect(() => {
    let live = true;
    window.addEventListener("resize", remeasure);
    void document.fonts?.ready.then(() => live && remeasure());
    return () => {
      live = false;
      window.removeEventListener("resize", remeasure);
    };
  }, [remeasure]);

  const systemReduced = usePrefersReducedMotion();
  const reduced = reducedMotion ?? systemReduced;

  const overflows = measured.content > measured.box;
  const engaged = mode === "always" || hovered || focused;
  const moving = overflows && !reduced && !clip && engaged;
  // Under reduced motion, and with `clip`, the full text replaces the ellipsis while it is looked at.
  const revealed = overflows && !moving && (reduced || clip) && (hovered || focused);
  const state = !overflows
    ? "fits"
    : moving
      ? held
        ? "paused"
        : "moving"
      : revealed
        ? "revealed"
        : "ellipsis";
  const focusable = tabStop && overflows && (clip || reduced || mode === "focus");

  return (
    <span
      className={["marquee", className].filter(Boolean).join(" ")}
      role="group"
      aria-label={text}
      data-state={state}
      tabIndex={focusable ? 0 : undefined}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
    >
      <span className="marquee__box" ref={box}>
        {moving ? (
          <Track
            key={text}
            text={text}
            content={measured.content}
            held={held}
            scheduler={scheduler}
            copyRef={copy}
          />
        ) : (
          <span className="marquee__copy" ref={copy} aria-hidden="true">
            {text}
          </span>
        )}
      </span>
      {revealed && (
        <span className="marquee__full" aria-hidden="true">
          {text}
        </span>
      )}
      {state === "paused" && <span className="marquee__pause" aria-hidden="true" />}
      {moving && mode === "always" && (
        <button type="button" className="marquee__hold" onClick={() => setHeld((now) => !now)}>
          {held ? "Resume the title" : "Pause the title"}
        </button>
      )}
    </span>
  );
}
