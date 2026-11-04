/**
 * The writes in flight, so that ending the application waits for them: a write that was asked
 * for is finished (or has failed) before the process goes.
 */
export class WriteTracker {
  readonly #pending = new Set<Promise<unknown>>();

  /** Runs `write` and counts it as in flight until it settles. */
  track<T>(write: () => Promise<T>): Promise<T> {
    const running = write();
    const settled = running.then(
      () => undefined,
      () => undefined,
    );
    this.#pending.add(settled);
    void settled.then(() => this.#pending.delete(settled));
    return running;
  }

  /** Resolves once every write started so far has settled (never rejects). */
  async idle(): Promise<void> {
    while (this.#pending.size > 0) await Promise.all([...this.#pending]);
  }
}
