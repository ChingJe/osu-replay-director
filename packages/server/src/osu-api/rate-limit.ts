/**
 * The osu! API's rate limit on our side: at most `perMinute` requests in any 60 seconds
 * (a sliding window over the send times), and, for the requests that ask for it, a minimum
 * interval since the previous one of their kind (replay downloads). A request over the limit
 * waits for its turn, in the order requests came; one that would wait longer than `maxWaitMs`
 * fails at once with API_RATE_LIMITED instead of waiting. After a 429 answer the caller calls
 * `pauseFor` with the wait the website asked for, and every request waits until it is over; the
 * requests already waiting that would now wait longer than `maxWaitMs` fail at once too. A
 * patient request waits for our own limit however long, but not for a longer pause than that.
 *
 * Time comes from the `now` and `sleep` given, so tests run without real waiting. `now` is a
 * monotonic clock: with the system's, setting it back an hour would hold every request for an hour.
 */

import { OrdError } from '../errors.ts';

export interface RateLimiterOptions {
  /** `OSU_API_REQUESTS_PER_MINUTE`. */
  perMinute: number;
  /** Longest wait before failing, ms (60,000). */
  maxWaitMs: number;
  /** Ms from any start; must never go back, as the clock of the computer can. */
  now?: () => number;
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
}

/** A kind of request with its own minimum interval (downloads: `OSU_API_DOWNLOAD_INTERVAL_MS`). */
export interface ThrottledKind {
  name: string;
  intervalMs: number;
}

/** The window the limit counts over, ms. */
const WINDOW_MS = 60_000;

interface Waiter {
  kind: ThrottledKind | undefined;
  patient: boolean;
  resolve(): void;
  reject(reason: unknown): void;
}

export class RateLimiter {
  private readonly perMinute: number;
  private readonly maxWaitMs: number;
  private readonly now: () => number;
  private readonly sleep: (ms: number, signal?: AbortSignal) => Promise<void>;
  /** When the counted requests were sent, oldest first (only the last minute is kept). */
  private sent: number[] = [];
  /** When a request of each throttled kind was last sent. */
  private readonly lastOfKind = new Map<string, number>();
  private pausedUntil = 0;
  /** Requests waiting for their turn, first come first. */
  private readonly queue: Waiter[] = [];
  /** Wakes the pump early (a waiter left, a pause changed); null while it is not sleeping. */
  private wake: AbortController | null = null;
  private pumping = false;

  constructor(options: RateLimiterOptions) {
    this.perMinute = options.perMinute;
    this.maxWaitMs = options.maxWaitMs;
    this.now = options.now ?? (() => performance.now());
    this.sleep = options.sleep ?? defaultSleep;
  }

  /**
   * Resolves when a request may be sent now (and counts it as sent). Rejects with an `OrdError`
   * API_RATE_LIMITED when the wait would be longer than `maxWaitMs` (for a `patient` request:
   * when the website's pause would), and with the signal's reason when aborted (the request is
   * then not counted).
   */
  acquire(kind?: ThrottledKind, signal?: AbortSignal, patient = false): Promise<void> {
    if (signal?.aborted) return Promise.reject(signal.reason);
    const now = this.now();
    const start = this.predictedStart(kind, now);
    if (this.isRefused(start, patient, now)) return Promise.reject(tooLong(start - now));
    return new Promise<void>((resolve, reject) => {
      const waiter: Waiter = { kind, patient, resolve, reject };
      const onAbort = (): void => {
        const index = this.queue.indexOf(waiter);
        if (index < 0) return;
        this.queue.splice(index, 1);
        reject(signal?.reason);
        this.wake?.abort();
      };
      signal?.addEventListener('abort', onAbort, { once: true });
      waiter.resolve = () => {
        signal?.removeEventListener('abort', onAbort);
        resolve();
      };
      waiter.reject = (reason) => {
        signal?.removeEventListener('abort', onAbort);
        reject(reason);
      };
      this.queue.push(waiter);
      void this.pump();
    });
  }

  /** Requests sent in the last 60 seconds. */
  sentLastMinute(): number {
    const now = this.now();
    return this.sent.filter((time) => time > now - WINDOW_MS && time <= now).length;
  }

  pauseFor(ms: number): void {
    const time = this.now() + ms;
    if (time <= this.pausedUntil) return;
    this.pausedUntil = time;
    this.dropOverdueWaiters();
    this.wake?.abort();
  }

  /**
   * Fails the waiting requests that would now start later than `maxWaitMs` from now, as
   * `acquire` fails new ones: a long pause must not keep them waiting past what they were
   * promised. The others keep their place; each failed one frees its turn for those behind it.
   */
  private dropOverdueWaiters(): void {
    const now = this.now();
    const sent = this.sent.filter((time) => time > now - WINDOW_MS);
    const last = new Map(this.lastOfKind);
    let previous = now;
    for (const waiter of [...this.queue]) {
      const start = this.earliest(waiter.kind, previous, sent, last);
      if (this.isRefused(start, waiter.patient, now)) {
        this.queue.splice(this.queue.indexOf(waiter), 1);
        waiter.reject(tooLong(start - now));
        continue;
      }
      previous = start;
      sent.push(start);
      if (waiter.kind) last.set(waiter.kind.name, start);
    }
  }

  /** Whether a request that could be sent at `start` fails at once instead of waiting. */
  private isRefused(start: number, patient: boolean, now: number): boolean {
    return (patient ? this.pausedUntil : start) - now > this.maxWaitMs;
  }

  /**
   * The earliest time a request of `kind` may be sent, given what was sent, the pause, and the
   * requests already waiting ahead of it (each takes its turn first).
   */
  private predictedStart(kind: ThrottledKind | undefined, now: number): number {
    const sent = [...this.sent];
    const last = new Map(this.lastOfKind);
    let previous = now;
    for (const waiter of this.queue) {
      previous = this.earliest(waiter.kind, previous, sent, last);
      sent.push(previous);
      if (waiter.kind) last.set(waiter.kind.name, previous);
    }
    return this.earliest(kind, previous, sent, last);
  }

  /** The earliest time not before `from` that keeps every limit, for these send times. */
  private earliest(
    kind: ThrottledKind | undefined,
    from: number,
    sent: readonly number[],
    last: ReadonlyMap<string, number>,
  ): number {
    let time = Math.max(from, this.pausedUntil);
    if (sent.length >= this.perMinute) {
      time = Math.max(time, (sent[sent.length - this.perMinute] as number) + WINDOW_MS);
    }
    const previous = kind ? last.get(kind.name) : undefined;
    if (kind && previous !== undefined) time = Math.max(time, previous + kind.intervalMs);
    return time;
  }

  /** Lets the waiters go one at a time, each as soon as the limits allow. */
  private async pump(): Promise<void> {
    if (this.pumping) return;
    this.pumping = true;
    try {
      for (;;) {
        const head = this.queue[0];
        if (head === undefined) return;
        const now = this.now();
        this.sent = this.sent.filter((time) => time > now - WINDOW_MS);
        const start = this.earliest(head.kind, now, this.sent, this.lastOfKind);
        if (start <= now) {
          this.queue.shift();
          this.sent.push(now);
          if (head.kind) this.lastOfKind.set(head.kind.name, now);
          head.resolve();
          continue;
        }
        const wake = new AbortController();
        this.wake = wake;
        try {
          await this.sleep(start - now, wake.signal);
        } catch {
          // Woken early: look again.
        } finally {
          this.wake = null;
        }
      }
    } finally {
      this.pumping = false;
    }
  }
}

/** The error of a request that would wait longer than `maxWaitMs`. */
function tooLong(waitMs: number): OrdError {
  const seconds = Math.ceil(waitMs / 1000);
  return new OrdError(
    'API_RATE_LIMITED',
    `Too many osu! API requests; the next one could be sent in ${seconds} s. Try again later.`,
  );
}

export function defaultSleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason);
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = (): void => {
      clearTimeout(timer);
      reject(signal?.reason);
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}
