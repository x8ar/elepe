import { useEffect, useRef, type RefObject } from "react";

/** What a browser puts in the tab order (a slider is a div with a role and a tabindex). */
const OPERABLE = 'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])';

/**
 * The first key under `root` a listener can operate now: not hidden, not
 * `inert`, not disabled, and not the visually hidden heading focus lands on.
 */
export function firstOperable(root: ParentNode | null): HTMLElement | null {
  if (root === null) return null;
  return [...root.querySelectorAll<HTMLElement>(OPERABLE)].find(operable) ?? null;
}

function operable(element: HTMLElement): boolean {
  if (element.closest("[hidden], [inert], .sr-only")) return false;
  return !element.matches(":disabled") && element.getAttribute("aria-disabled") !== "true";
}

/**
 * Where focus lands on a screen: the cover key of the album on show when the shelf has one
 * (its title marquee may put a pause key before it in tab order), else the first operable key.
 */
function entryKey(root: ParentNode | null): HTMLElement | null {
  const cover = root?.querySelector<HTMLElement>(".crate__cover");
  return cover && operable(cover) ? cover : firstOperable(root);
}

/** The part of the device the listener is looking at: the strip while a record is on the platter, the panel otherwise. */
function screenRoot(device: HTMLElement, onPlatter: boolean): Element | null {
  return device.querySelector(onPlatter ? ".turntable__actions" : ".device__panel");
}

/**
 * Keeps keyboard focus on something the listener can see and operate (G3 F13):
 * at launch, once the screen has a key (the gate's, the shelf's, or the strip's
 * when a record is already on the platter), unless the listener has moved focus
 * already; and when the record goes back, because the key that was pressed is
 * gone and the turntable's own heading is out of sight.
 */
export function useScreenFocus(device: RefObject<HTMLElement | null>, onPlatter: boolean): void {
  // What the launch watcher reads, kept current without re-running it.
  const platter = useRef(onPlatter);
  useEffect(() => {
    platter.current = onPlatter;
  }, [onPlatter]);

  useEffect(() => {
    const root = device.current;
    if (root === null) return;
    const nobodyChoseYet = () => document.activeElement === null || document.activeElement === document.body;
    let placed = false;
    const place = () => {
      if (placed) return;
      if (!nobodyChoseYet()) {
        placed = true;
        return;
      }
      const key = entryKey(screenRoot(root, platter.current));
      if (key === null) return;
      key.focus();
      placed = true;
    };
    place();
    if (placed) return;
    // The shelf and the strip arrive after the first render, as their data does.
    const watch = new MutationObserver(() => {
      place();
      if (placed) watch.disconnect();
    });
    watch.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ["hidden", "disabled"] });
    return () => watch.disconnect();
  }, [device]);

  const before = useRef(onPlatter);
  useEffect(() => {
    const returned = before.current && !onPlatter;
    before.current = onPlatter;
    if (returned && device.current) entryKey(screenRoot(device.current, false))?.focus();
  }, [device, onPlatter]);
}
