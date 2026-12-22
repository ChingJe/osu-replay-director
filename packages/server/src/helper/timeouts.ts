/**
 * How long the helper client lets things take: a request, the batches and plays of the pp
 * calculator (which grow with their size), a cancellation, and the helper's shutdown.
 */

export interface HelperTimeouts {
  /**
   * Default time a request may take, in milliseconds (30 s). The helper handles one request at
   * a time, so the client sends the next one only once the previous one is answered, and a
   * request's time starts when it is sent: waiting behind others does not count.
   */
  timeoutMs?: number;
  /** Time `lazer.readIndex` may take (180 s). */
  readIndexTimeoutMs?: number;
  /**
   * Time `pp.difficulty` and `pp.play` may take before the work they do (300 s). The difficulty
   * of every cut of a beatmap grows with the square of its objects (about 30 s for 10,000), so
   * a request whose object count is known gets `ppObjectSquaredTimeoutMs` per object squared
   * on top of it; one whose count is unknown gets `ppUnknownSizeTimeoutMs` instead.
   */
  ppTimeoutMs?: number;
  /** See `ppTimeoutMs` (0.0015 ms: about five times the measured time; 20,000 objects add 600 s). */
  ppObjectSquaredTimeoutMs?: number;
  /** See `ppTimeoutMs` (30 min). */
  ppUnknownSizeTimeoutMs?: number;
  /**
   * Time `pp.stars` and `pp.scores` may take before their items (90 s). It must exceed the
   * helper's own limit for one item (`PpBatch.ItemTimeLimit`): that one fails a slow item alone,
   * this one the whole batch.
   */
  ppBatchTimeoutMs?: number;
  /**
   * Time each item of a batch adds to `ppBatchTimeoutMs` (2 s). Typical items take tens of
   * milliseconds.
   */
  ppItemTimeoutMs?: number;
  /**
   * How long a request that timed out may take to answer `$/cancel` before the helper is
   * stopped (5 s). The helper's long work checks for cancellation often.
   */
  cancelGraceMs?: number;
  /** How long `close` waits for the process to end after `helper.shutdown` (2 s). */
  shutdownGraceMs?: number;
}

const DEFAULT_TIMEOUT_MS = 30_000;
const DEFAULT_READ_INDEX_TIMEOUT_MS = 180_000;
const DEFAULT_PP_TIMEOUT_MS = 300_000;
const DEFAULT_PP_OBJECT_SQUARED_TIMEOUT_MS = 0.0015;
const DEFAULT_PP_UNKNOWN_SIZE_TIMEOUT_MS = 30 * 60_000;
const DEFAULT_CANCEL_GRACE_MS = 5_000;
const DEFAULT_PP_BATCH_TIMEOUT_MS = 90_000;
const DEFAULT_PP_ITEM_TIMEOUT_MS = 2_000;
const DEFAULT_SHUTDOWN_GRACE_MS = 2_000;
/** How long to wait for a killed process to end. */
export const EXIT_WAIT_MS = 5_000;
/** `setTimeout` takes at most 2^31 - 1 ms (about 24.8 days); pp requests wait 24 h at most. */
const MAX_PP_TIMEOUT_MS = 24 * 60 * 60_000;

/** How long the default request may take, ms. */
export function requestTimeoutMs(timeouts: HelperTimeouts): number {
  return timeouts.timeoutMs ?? DEFAULT_TIMEOUT_MS;
}

/** How long `lazer.readIndex` may take, ms. */
export function readIndexTimeoutMs(timeouts: HelperTimeouts): number {
  return timeouts.readIndexTimeoutMs ?? DEFAULT_READ_INDEX_TIMEOUT_MS;
}

/** How long a request that timed out may take to answer `$/cancel`, ms. */
export function cancelGraceMs(timeouts: HelperTimeouts): number {
  return timeouts.cancelGraceMs ?? DEFAULT_CANCEL_GRACE_MS;
}

/** How long `close` waits for the process to end after `helper.shutdown`, ms. */
export function shutdownGraceMs(timeouts: HelperTimeouts): number {
  return timeouts.shutdownGraceMs ?? DEFAULT_SHUTDOWN_GRACE_MS;
}

/** The time `pp.difficulty` and `pp.play` may take for a beatmap of `objectCount` objects. */
export function ppTimeoutMs(timeouts: HelperTimeouts, objectCount: number | undefined): number {
  const base = timeouts.ppTimeoutMs ?? DEFAULT_PP_TIMEOUT_MS;
  // A count of 0 is a library that does not know it (such entries still have objects).
  if (objectCount === undefined || !Number.isFinite(objectCount) || objectCount <= 0) {
    return Math.max(base, timeouts.ppUnknownSizeTimeoutMs ?? DEFAULT_PP_UNKNOWN_SIZE_TIMEOUT_MS);
  }
  const perSquare = timeouts.ppObjectSquaredTimeoutMs ?? DEFAULT_PP_OBJECT_SQUARED_TIMEOUT_MS;
  return Math.min(base + objectCount * objectCount * perSquare, MAX_PP_TIMEOUT_MS);
}

/** The time a batch of `items` (stars or scores) may take. */
export function batchTimeoutMs(timeouts: HelperTimeouts, items: number): number {
  const base = timeouts.ppBatchTimeoutMs ?? DEFAULT_PP_BATCH_TIMEOUT_MS;
  return base + items * (timeouts.ppItemTimeoutMs ?? DEFAULT_PP_ITEM_TIMEOUT_MS);
}
