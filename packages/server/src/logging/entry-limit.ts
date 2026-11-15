/**
 * A limit on how many entries a source may write to the log in a second. A page that fails in a
 * loop can send thousands of entries a second; each one is a synchronous write in the main
 * process, so the number that reach the log is capped and the rest are only counted, with one
 * line saying how many were dropped.
 */

/** The most entries one source may write in one second. */
export const MAX_ENTRIES_PER_SECOND = 20;
/** The length of the window the limit counts in, ms. */
export const ENTRY_WINDOW_MS = 1000;

export interface EntryLimit {
  /** Whether the entry now arriving is written; false when the second's allowance is used up. */
  allow(): boolean;
}

/**
 * A limit of `maxPerSecond` entries in each window. `dropped` is told how many entries a window
 * dropped, once, when the window ends (also when no entry comes after it).
 */
export function createEntryLimit(
  dropped: (count: number) => void,
  maxPerSecond: number = MAX_ENTRIES_PER_SECOND,
): EntryLimit {
  let windowStart = -Infinity;
  let written = 0;
  let missed = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const endWindow = (): void => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
    const count = missed;
    missed = 0;
    written = 0;
    if (count > 0) dropped(count);
  };

  return {
    allow() {
      // A monotonic clock: a change of the system time must not hold the window shut.
      const now = performance.now();
      if (now - windowStart >= ENTRY_WINDOW_MS) {
        endWindow();
        windowStart = now;
      }
      if (written < maxPerSecond) {
        written++;
        return true;
      }
      if (missed++ === 0) {
        // The window may end with nothing more coming: the count is still told.
        timer = setTimeout(endWindow, windowStart + ENTRY_WINDOW_MS - now);
        timer.unref();
      }
      return false;
    },
  };
}
