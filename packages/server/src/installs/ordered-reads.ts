/**
 * Reading many files a few at a time while handling the results one at a time, in order. A scan
 * that reads its files strictly one after another spends most of its time waiting for each file
 * system call; starting the next few reads early hides that wait, and handling the results in
 * order keeps everything the scan reports (results, counts, warnings, progress) exactly as it
 * would be with one read at a time.
 */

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
   * Stops the work: it is checked before each item is handled, no read starts once the abort is
   * noticed, and the call then rejects with its reason.
   */
  signal?: AbortSignal | undefined;
}

type Outcome<R> = { ok: true; value: R } | { ok: false; error: unknown };

/**
 * Calls `read` for each item, up to `concurrency` at once and in item order, and `use` with each
 * result strictly in item order, once that item's read is done. Whatever must happen in order
 * (counting, adding to a map, warning, reporting progress) belongs in `use`; `read` should only
 * read and parse.
 *
 * The signal is checked before each item is handled, as a one-at-a-time loop checks it before
 * each read: an item whose turn has come is handled once its read is done even if the signal
 * aborts meanwhile, just as one-at-a-time reading would handle it, so an abort while the last
 * item is read lets the call resolve. Once the abort is noticed, no read starts and the call
 * rejects with the signal's reason; reads already started for later items are awaited and their
 * results dropped. When `read` rejects or `use` throws, no read starts either and the call
 * rejects with that error at that item's turn. In every case it rejects only once every read it
 * started has settled, so nothing it started still runs after it ends.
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
