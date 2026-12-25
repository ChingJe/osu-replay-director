// A per-second cap on the log entries of one source: each entry is a synchronous write in the
// main process and a page failing in a loop can send thousands, so the rest are only counted.

export const MAX_ENTRIES_PER_SECOND = 20;
const ENTRY_WINDOW_MS = 1000;

export interface EntryLimit {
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
