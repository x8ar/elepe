import type { Scheduler } from "../features/turntable/motion/useMotion";

/** A clock and a frame loop that a test turns by hand. Not imported by production code. */
export class ManualScheduler implements Scheduler {
  time = 0;
  private callbacks = new Map<number, (now: number) => void>();
  private ids = 0;

  now = () => this.time;
  request = (callback: (now: number) => void) => {
    this.ids += 1;
    this.callbacks.set(this.ids, callback);
    return this.ids;
  };
  cancel = (handle: number) => {
    this.callbacks.delete(handle);
  };

  /** Frames waiting to run. */
  get pending() {
    return this.callbacks.size;
  }

  /** Runs frames `frameMs` apart until `ms` have passed; `onFrame` sees each one. */
  advance(ms: number, frameMs = 10, onFrame: (now: number) => void = () => undefined) {
    const end = this.time + ms;
    while (this.time < end) {
      this.time = Math.min(end, this.time + frameMs);
      const [id, callback] = [...this.callbacks][0] ?? [];
      if (id === undefined || callback === undefined) continue;
      this.callbacks.delete(id);
      callback(this.time);
      onFrame(this.time);
    }
  }
}
