/**
 * Calls `run` once `restMs` have passed without another `poke`: work that follows a stream of
 * changes (a fader being dragged) waits until they stop.
 */
export class RestTimer {
  private timer: ReturnType<typeof setTimeout> | null = null;
  private readonly restMs: number;
  private readonly run: () => void;

  constructor(restMs: number, run: () => void) {
    this.restMs = restMs;
    this.run = run;
  }

  /** Something changed: `run` is called `restMs` after the last call of this. */
  poke(): void {
    this.cancel();
    this.timer = setTimeout(() => {
      this.timer = null;
      this.run();
    }, this.restMs);
  }

  /** Calls `run` now if a call is waiting (nothing is more to wait for), and drops the wait. */
  flush(): void {
    if (this.timer === null) return;
    this.cancel();
    this.run();
  }

  /** Drops the call that is waiting, if any. */
  cancel(): void {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
  }
}
