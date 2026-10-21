/**
 * Runs a piece of async work for the latest request only. A request made
 * while the work runs waits for it, however many come in meanwhile, and
 * then the work runs once more; the result of a run that newer requests
 * overtook is dropped. A run that fails reports the failure (unless newer
 * requests overtook it too) and the next request runs as usual. A run can
 * also be made stale before its newer request comes (`invalidate`).
 */
export class LatestRun<T> {
  private readonly work: () => Promise<T>;
  private readonly done: (result: T) => void;
  private readonly failed: (error: unknown) => void;
  private running = false;
  private again = false;
  private stale = false;
  private disposed = false;

  constructor(work: () => Promise<T>, done: (result: T) => void, failed: (error: unknown) => void) {
    this.work = work;
    this.done = done;
    this.failed = failed;
  }

  request(): void {
    if (this.disposed) return;
    if (this.running) {
      this.again = true;
      return;
    }
    void this.run();
  }

  /**
   * Drops the outcome of the run going on, if any, without running again:
   * for a newer request that is still to come.
   */
  invalidate(): void {
    if (this.running) this.stale = true;
  }

  /** Drops what is running and every request after it. */
  dispose(): void {
    this.disposed = true;
  }

  private async run(): Promise<void> {
    this.running = true;
    this.stale = false;
    let outcome: { ok: true; result: T } | { ok: false; error: unknown };
    try {
      outcome = { ok: true, result: await this.work() };
    } catch (error) {
      outcome = { ok: false, error };
    } finally {
      this.running = false;
    }
    if (this.disposed) return;
    if (this.again) {
      // A newer request came in meanwhile: this outcome is already old.
      this.again = false;
      void this.run();
      return;
    }
    if (this.stale) return;
    try {
      if (outcome.ok) this.done(outcome.result);
      else this.failed(outcome.error);
    } catch (error) {
      // Reported here: nothing awaits the run.
      console.error(error);
    }
  }
}
