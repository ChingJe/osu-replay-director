/**
 * Holds back the library lists' refresh while the user scrolls a list. A refresh reads the
 * lists again, indexes them (about 50 ms for 5,000 sets) and redraws, which shows as one long
 * frame in the middle of a scroll; the main process announces a change every few seconds while
 * the star ratings and pp are computed. The refresh runs once scrolling has stopped for
 * {@link SCROLL_QUIET_MS}, or at the latest {@link MAX_DEFERRAL_MS} after it was asked for, so
 * that a long scroll does not keep the lists out of date indefinitely.
 */

/** How long after the last scroll event the list counts as at rest, ms. */
export const SCROLL_QUIET_MS = 250;
/** The longest a requested refresh waits for the scrolling to stop, ms. */
export const MAX_DEFERRAL_MS = 10_000;

export class RefreshPacer {
  readonly #run: () => void;
  readonly #now: () => number;
  #lastScroll = Number.NEGATIVE_INFINITY;
  /** When the refresh now waiting was asked for; null when none waits. */
  #askedAt: number | null = null;
  #timer: ReturnType<typeof setTimeout> | undefined;

  constructor(run: () => void, now: () => number = () => performance.now()) {
    this.#run = run;
    this.#now = now;
  }

  /** A list was scrolled. */
  scrolled(): void {
    this.#lastScroll = this.#now();
  }

  /** Asks for a refresh: it runs now unless a list is being scrolled. Asks made while one waits share it. */
  request(): void {
    if (this.#askedAt !== null) return;
    this.#askedAt = this.#now();
    this.#check();
  }

  dispose(): void {
    clearTimeout(this.#timer);
    this.#askedAt = null;
  }

  #check(): void {
    const asked = this.#askedAt;
    if (asked === null) return;
    const now = this.#now();
    const quietFor = now - this.#lastScroll;
    if (quietFor >= SCROLL_QUIET_MS || now - asked >= MAX_DEFERRAL_MS) {
      this.#askedAt = null;
      this.#run();
      return;
    }
    const wait = Math.min(SCROLL_QUIET_MS - quietFor, MAX_DEFERRAL_MS - (now - asked));
    this.#timer = setTimeout(() => this.#check(), Math.max(1, wait));
  }
}
