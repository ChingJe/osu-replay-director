/**
 * The osu! API's rate limit on our side: at most `perMinute` requests in any 60 seconds
 * (a sliding window over the send times), and, for the requests that ask for it, a minimum
 * interval since the previous one of their kind (replay downloads). A request over the limit
 * waits for its turn, in the order requests came; one that would wait longer than `maxWaitMs`
 * fails at once with API_RATE_LIMITED instead of waiting. After a 429 answer the caller calls
 * `pauseUntil` with the time the website asked for, and every request waits until then.
 *
 * Time comes from the `now` and `sleep` given, so tests run without real waiting.
 */

export interface RateLimiterOptions {
  /** `OSU_API_REQUESTS_PER_MINUTE`. */
  perMinute: number;
  /** Longest wait before failing, ms (60,000). */
  maxWaitMs: number;
  now?: () => number;
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
}

/** A kind of request with its own minimum interval (downloads: `OSU_API_DOWNLOAD_INTERVAL_MS`). */
export interface ThrottledKind {
  name: string;
  intervalMs: number;
}

export class RateLimiter {
  constructor(options: RateLimiterOptions) {
    void options;
  }

  /**
   * Resolves when a request may be sent now (and counts it as sent). Rejects with an `OrdError`
   * API_RATE_LIMITED when the wait would be longer than `maxWaitMs`, and with the signal's
   * reason when aborted (the request is then not counted).
   */
  acquire(kind?: ThrottledKind, signal?: AbortSignal): Promise<void> {
    void kind;
    void signal;
    return Promise.reject(new Error('not implemented'));
  }

  /** Requests sent in the last 60 seconds. */
  sentLastMinute(): number {
    throw new Error('not implemented');
  }

  /** Holds every request until `time` (ms since 1970-01-01 UTC), after a 429. */
  pauseUntil(time: number): void {
    void time;
    throw new Error('not implemented');
  }
}
