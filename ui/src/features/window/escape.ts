/**
 * Whether a `keydown` is a press of Escape. A held key repeats the event, and a
 * repeat must not count: it would close the next layer down the moment the one
 * above it has gone. Every Escape handler asks this.
 */
export function isEscapePress(event: { key: string; repeat: boolean }): boolean {
  return event.key === "Escape" && !event.repeat;
}
