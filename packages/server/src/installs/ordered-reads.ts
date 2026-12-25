// Reading many files a few at a time while handling the results one at a time, in order, so that a
// scan reports exactly what it would with one read at a time while the file system waits overlap.

/**
 * Reads in flight at once. The Songs folder and the replays are often on a slow disk or, under
 * WSL, on a Windows drive, where each file system call waits; a few reads at once hide most of
 * that wait. More gains little there and competes with the rest of the app for the disk.
 */
export const READ_CONCURRENCY = 4;

/**
 * How far ahead of the item being handled the reads may run, as a multiple of the concurrency:
 * results that wait for an earlier slow read are held in memory, so their number stays bounded.
 */
const WINDOW_FACTOR = 4;

/**
 * How many items, from the one being handled on, may have their reads started (and their results
 * held) at once for a given concurrency.
 */
export function readWindow(concurrency: number): number {
  return concurrency * WINDOW_FACTOR;
}

export interface ReadInOrderOptions {
  /** Reads in flight at most (default {@link READ_CONCURRENCY}); 1 reads one at a time. */
  concurrency?: number | undefined;
  /**
   * Stops the work: it is checked before each item is handled, so an abort while the last item is
   * read still resolves. No read starts once the abort is noticed, and the call then rejects with
   * its reason.
   */
  signal?: AbortSignal | undefined;
}

type Outcome<R> = { ok: true; value: R } | { ok: false; error: unknown };

/**
 * Calls `read` for up to `concurrency` items at once and `use` with each result strictly in item
 * order: counting, warnings and progress belong in `use`. An abort, a rejected `read` or a throwing
 * `use` rejects at that item's turn, and only once every read it started has settled.
 */
export async function readInOrder<T, R>(
  items: readonly T[],
  read: (item: T, index: number) => Promise<R>,
  use: (result: R, item: T, index: number) => void,
  options: ReadInOrderOptions = {},
): Promise<void> {
  const concurrency = options.concurrency ?? READ_CONCURRENCY;
  if (!Number.isInteger(concurrency) || concurrency < 1) {
    throw new RangeError(
      `The concurrency must be a whole number of at least 1, not ${concurrency}.`,
    );
  }
  const { signal } = options;
  const window = readWindow(concurrency);
  // The outcome of each started read that is not used yet, by item index (at most `window` of
  // them); an outcome never rejects, so a read that fails while an earlier item is handled cannot
  // become an unhandled rejection.
  const outcomes = new Map<number, Promise<Outcome<R>>>();
  let started = 0;
  let running = 0;
  let current = 0;
  let stopped = false;

  const startReads = (): void => {
    while (
      !stopped &&
      signal?.aborted !== true &&
      running < concurrency &&
      started < items.length &&
      started < current + window
    ) {
      const index = started++;
      running++;
      let pending: Promise<R>;
      try {
        pending = read(items[index]!, index);
      } catch (error) {
        pending = Promise.reject(error);
      }
      outcomes.set(
        index,
        Promise.resolve(pending).then(
          (value) => settle({ ok: true, value }),
          (error: unknown) => settle({ ok: false, error }),
        ),
      );
    }
  };
  const settle = (outcome: Outcome<R>): Outcome<R> => {
    running--;
    startReads();
    return outcome;
  };

  try {
    for (; current < items.length; current++) {
      signal?.throwIfAborted();
      // Every earlier read has settled, so this item's read starts here if it has not yet.
      startReads();
      const outcome = await outcomes.get(current)!;
      outcomes.delete(current);
      if (!outcome.ok) throw outcome.error;
      use(outcome.value, items[current]!, current);
    }
  } catch (error) {
    stopped = true;
    await Promise.all(outcomes.values());
    throw error;
  }
}
