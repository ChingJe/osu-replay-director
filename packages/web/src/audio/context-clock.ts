import type { AudioContextLike } from './context.ts';

/**
 * How fast the estimated offset between the two clocks may fall, in seconds
 * per second. It lets the estimate follow an audio clock that runs slower
 * than the system clock, and recover after a short audio glitch.
 */
const DELTA_DECAY = 0.002;

/**
 * `currentTime` lagging the estimate by more than the resync threshold is
 * treated as a discontinuity (device stalled) and restarts the estimate. The
 * threshold follows the observed size of the steps of `currentTime`:
 * `max(MIN_RESYNC_LAG, RESYNC_STEPS x step + RESYNC_MARGIN)`, all in seconds.
 * Until a step has been observed it is INITIAL_RESYNC_LAG.
 */
const MIN_RESYNC_LAG = 0.1;
const RESYNC_STEPS = 2;
const RESYNC_MARGIN = 0.05;
const INITIAL_RESYNC_LAG = 0.5;

/**
 * Factor applied to the remembered step size each time `currentTime` steps,
 * so that one oversized observation (a main-thread hitch spanning several
 * steps) is forgotten after a few steps.
 */
const STEP_MEMORY = 0.9;

/**
 * Samples further apart than this (ms of the performance clock) say nothing
 * about the step size or the offset: no frames ran (a hidden window), and the
 * audio clock may have lost time against the system clock meanwhile (a
 * sleeping device, a throttled audio thread). The estimate starts again.
 */
const MAX_SAMPLE_GAP_MS = 250;

/**
 * However the estimate goes wrong, "now" is never more than the resync
 * threshold, and at least this many seconds, ahead of `currentTime`: music
 * anchored in the future would stay silent, and the clock stand still, until
 * `currentTime` caught up.
 */
const MIN_MAX_LEAD = 0.1;

export interface ContextClockOptions {
  /** Millisecond clock in the timebase of DOM event timestamps. Defaults to `performance.now()`. */
  now?: () => number;
  /**
   * When false, {@link ContextClock.now} returns `AudioContext.currentTime`
   * unmodified and timestamps are converted with a single sample of the two
   * clocks. Defaults to true.
   */
  smoothing?: boolean;
}

/**
 * Reads `AudioContext.currentTime` with sub-step resolution and relates it
 * to `performance.now()`.
 *
 * `currentTime` only advances once per audio callback (about 3 ms, 10 ms, or
 * well over 100 ms on some devices), so read directly it is a staircase that
 * lags the real audio timeline by up to one step. Every read here samples
 * both clocks; the largest recent `currentTime - performance.now()` is the
 * sample taken right after a step, i.e. the true offset between the clocks.
 * The context time for any performance timestamp is that timestamp plus the
 * offset.
 *
 * The result is always derived from `currentTime`: {@link now} never precedes
 * it, is at most about one step ahead of it, and never decreases.
 */
export class ContextClock {
  private readonly context: AudioContextLike;
  private readonly perfNow: () => number;
  private readonly smoothing: boolean;
  /** Estimated `context time - performance time`, in seconds; null before the first sample. */
  private delta: number | null = null;
  /** Performance time of the previous sample, in ms. */
  private lastPerf = 0;
  /** `currentTime` at the previous sample; null before the first sample. */
  private lastRaw: number | null = null;
  /** Recent size of the steps of `currentTime`, in seconds; 0 before any was observed. */
  private step = 0;
  /** Largest value returned by `now()`. */
  private lastNow = Number.NEGATIVE_INFINITY;

  constructor(context: AudioContextLike, options: ContextClockOptions = {}) {
    this.context = context;
    this.perfNow = options.now ?? (() => performance.now());
    this.smoothing = options.smoothing ?? true;
  }

  /** Context time now, in seconds. Never lower than a value returned before. */
  now(): number {
    const time = this.timeAt(Number.POSITIVE_INFINITY);
    if (time > this.lastNow) this.lastNow = time;
    return this.lastNow;
  }

  /**
   * Context time, in seconds, at a timestamp of the performance clock (ms),
   * e.g. `event.timeStamp`. Timestamps in the future give the time now.
   * While the context is not running this is the frozen `currentTime`.
   */
  timeAt(performanceTimeMs: number): number {
    const perf = this.perfNow();
    const raw = this.context.currentTime;
    const running = this.context.state === undefined || this.context.state === 'running';
    if (!running) {
      this.delta = null;
      this.lastRaw = null;
      return raw;
    }

    if (this.lastRaw !== null && perf - this.lastPerf > MAX_SAMPLE_GAP_MS) {
      // `lastNow` is kept: the context time only ever advances, so "now"
      // catches up with it at once.
      this.delta = null;
      this.lastRaw = null;
    }

    if (this.lastRaw !== null && raw > this.lastRaw) {
      // Polling slower than the steps over-estimates the step; that only
      // makes the resync threshold more tolerant for a while.
      this.step = Math.max(raw - this.lastRaw, this.step * STEP_MEMORY);
    }
    this.lastRaw = raw;

    const sample = raw - perf / 1000;
    const resyncLag =
      this.step > 0
        ? Math.max(MIN_RESYNC_LAG, RESYNC_STEPS * this.step + RESYNC_MARGIN)
        : INITIAL_RESYNC_LAG;
    if (this.delta === null || !this.smoothing) {
      this.delta = sample;
    } else {
      const decayed = this.delta - (DELTA_DECAY * Math.max(0, perf - this.lastPerf)) / 1000;
      this.delta = sample >= decayed || decayed - sample > resyncLag ? sample : decayed;
    }
    this.lastPerf = perf;

    // "Now" is never before `currentTime` (the max also absorbs rounding),
    // nor far ahead of it.
    if (performanceTimeMs >= perf) {
      const maxLead = Math.max(resyncLag, MIN_MAX_LEAD);
      return Math.min(raw + maxLead, Math.max(raw, perf / 1000 + this.delta));
    }
    return performanceTimeMs / 1000 + this.delta;
  }
}
