/**
 * A lane of work that takes one task at a time, in the order they ask: what the import jobs use
 * so that only one conversion (which takes the processor) and only one copy or indexing (which
 * takes the disk) run at once, however many files are imported together. A task that is
 * cancelled while it waits for its turn leaves the line at once.
 */

import { OrdError } from '../errors.ts';

export class Lane {
  #busy = false;
  readonly #waiting: (() => void)[] = [];

  /**
   * Runs `task` when it is its turn. CANCELLED when `signal` is aborted before that (and
   * `task` never runs); once `task` has started it is the task's own business to watch the signal.
   */
  async run<T>(task: () => Promise<T>, signal?: AbortSignal): Promise<T> {
    await this.#enter(signal);
    try {
      return await task();
    } finally {
      this.#leave();
    }
  }

  #enter(signal: AbortSignal | undefined): Promise<void> {
    if (signal?.aborted)
      return Promise.reject(new OrdError('CANCELLED', 'The import was cancelled.'));
    if (!this.#busy) {
      this.#busy = true;
      return Promise.resolve();
    }
    return new Promise<void>((resolve, reject) => {
      const turn = () => {
        signal?.removeEventListener('abort', leaveLine);
        resolve();
      };
      const leaveLine = () => {
        const at = this.#waiting.indexOf(turn);
        if (at >= 0) this.#waiting.splice(at, 1);
        reject(new OrdError('CANCELLED', 'The import was cancelled.'));
      };
      this.#waiting.push(turn);
      signal?.addEventListener('abort', leaveLine, { once: true });
    });
  }

  #leave(): void {
    const next = this.#waiting.shift();
    // The lane stays busy for the next one in line.
    if (next === undefined) this.#busy = false;
    else next();
  }
}
