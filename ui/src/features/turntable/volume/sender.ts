/** At most one request per this many milliseconds. */
export const SEND_INTERVAL_MS = 250;

export interface Sender {
  /** Asks for `value` to be sent; only the latest unsent value is kept. */
  push(value: number): void;
  /** Forgets the unsent value (after a failure the listener's input is void). */
  cancel(): void;
}

/**
 * Latest-wins throttle for the volume requests. One request is in flight at a
 * time and two never start less than `interval` apart; whatever was pushed
 * meanwhile collapses to the last value, which is always sent in the end.
 */
export function createSender(
  send: (value: number) => Promise<void>,
  interval = SEND_INTERVAL_MS,
): Sender {
  let queued: number | null = null;
  let inFlight = false;
  let lastStart = Number.NEGATIVE_INFINITY;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const pump = () => {
    if (queued === null || inFlight || timer !== undefined) return;
    const wait = lastStart + interval - Date.now();
    if (wait > 0) {
      timer = setTimeout(() => {
        timer = undefined;
        pump();
      }, wait);
      return;
    }
    const value = queued;
    queued = null;
    inFlight = true;
    lastStart = Date.now();
    void send(value).finally(() => {
      inFlight = false;
      pump();
    });
  };

  return {
    push(value) {
      queued = value;
      pump();
    },
    cancel() {
      queued = null;
    },
  };
}
