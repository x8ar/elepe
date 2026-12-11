import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type RefObject,
} from "react";

import { MARQUEE_STEP_MS, marqueeOffset, passSteps } from "./marqueeSteps";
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
  className?: string;
}

/** The moving text: two copies, so the second one takes the place of the first. */
function Track({
  text,
  content,
  held,
  copyRef,
}: {
  text: string;
  content: number;
  held: boolean;
  copyRef: RefObject<HTMLSpanElement | null>;
}) {
  const steps = passSteps(content);
  const [offset, setOffset] = useState(0);
  const ticks = useRef(0);

  useEffect(() => {
    if (held) return;
    const timer = setInterval(() => {
      ticks.current += 1;
      setOffset(marqueeOffset(ticks.current * MARQUEE_STEP_MS, steps));
    }, MARQUEE_STEP_MS);
    return () => clearInterval(timer);
  }, [held, steps]);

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
 * container carries the full text as its name.
 */
export function Marquee({ text, mode = "always", measure = measureDom, className }: MarqueeProps) {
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

  const overflows = measured.content > measured.box;
  const engaged = mode === "always" || hovered || focused;
  const moving = overflows && engaged;
  const state = !overflows ? "fits" : !moving ? "ellipsis" : held ? "paused" : "moving";

  return (
    <span
      className={["marquee", className].filter(Boolean).join(" ")}
      role="group"
      aria-label={text}
      data-state={state}
      tabIndex={mode === "focus" && overflows ? 0 : undefined}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
    >
      <span className="marquee__box" ref={box}>
        {moving ? (
          <Track key={text} text={text} content={measured.content} held={held} copyRef={copy} />
        ) : (
          <span className="marquee__copy" ref={copy} aria-hidden="true">
            {text}
          </span>
        )}
      </span>
      {moving && mode === "always" && (
        <button type="button" className="marquee__hold" onClick={() => setHeld((now) => !now)}>
          {held ? "Resume the title" : "Pause the title"}
        </button>
      )}
    </span>
  );
}
