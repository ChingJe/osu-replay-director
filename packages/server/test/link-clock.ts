/**
 * A clock the test turns, for the loops of the links: a wait lasts until the test moves the time
 * past it. Nothing waits for real time.
 */
import type { LinkClock } from '../src/style-folders/links.ts';

export class FakeLinkClock implements LinkClock {
  time: number;
  readonly #waits = new Set<{ at: number; resolve: () => void }>();

  constructor(start = 1_000_000) {
    this.time = start;
  }

  now(): number {
    return this.time;
  }

  delay(ms: number): { done: Promise<void>; cancel(): void } {
    let resolve!: () => void;
    const done = new Promise<void>((resolveDone) => {
      resolve = resolveDone;
    });
    const entry = { at: this.time + ms, resolve };
    this.#waits.add(entry);
    return {
      done,
      cancel: () => {
        this.#waits.delete(entry);
        resolve();
      },
    };
  }

  /** How many waits are pending. */
  get waiting(): number {
    return this.#waits.size;
  }

  /** Moves the time on by `ms`, ending every wait that falls due on the way, earliest first. */
  advance(ms: number): void {
    const target = this.time + ms;
    for (;;) {
      const due = [...this.#waits].filter((entry) => entry.at <= target);
      if (due.length === 0) break;
      const next = due.reduce((a, b) => (a.at <= b.at ? a : b));
      this.#waits.delete(next);
      this.time = Math.max(this.time, next.at);
      next.resolve();
    }
    this.time = target;
  }
}
