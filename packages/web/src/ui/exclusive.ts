/** Letting one thing at a time run: asking for it again meanwhile does nothing. */

export class Exclusive {
  private running = false;

  /** Runs `run` unless a run is under way; resolves when it is over (at once when it was not started). */
  async run(run: () => Promise<void>): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      await run();
    } finally {
      this.running = false;
    }
  }
}
