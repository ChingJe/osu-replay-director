import { defaultSleep } from '../../src/osu-api/rate-limit.ts';

/** A clock for the osu! API tests: time moves only when a test (or `autoAdvance`) moves it. */
export class FakeClock {
  time: number;
  private timers: { due: number; resolve(): void }[] = [];

  constructor(start = 1_700_000_000_000) {
    this.time = start;
  }

  readonly now = (): number => this.time;

  /** Resolves once `advance` has moved the clock by `ms`; rejects when `signal` aborts first. */
  readonly sleep = (ms: number, signal?: AbortSignal): Promise<void> =>
    new Promise((resolve, reject) => {
      if (signal?.aborted) {
        reject(signal.reason);
        return;
      }
      const timer = { due: this.time + ms, resolve };
      this.timers.push(timer);
      signal?.addEventListener(
        'abort',
        () => {
          this.timers = this.timers.filter((other) => other !== timer);
          reject(signal.reason);
        },
        { once: true },
      );
    });

  /** Moves the clock forward by `ms`, waking each sleeper on the way at its due time. */
  async advance(ms: number): Promise<void> {
    const end = this.time + ms;
    for (;;) {
      await flush();
      const next = this.timers.filter((timer) => timer.due <= end).sort((a, b) => a.due - b.due)[0];
      if (next === undefined) break;
      this.time = Math.max(this.time, next.due);
      this.timers = this.timers.filter((timer) => timer !== next);
      next.resolve();
    }
    this.time = end;
    await flush();
  }

  /** Runs time forward until nothing sleeps any more (or `limitMs` passed). */
  async runAll(limitMs = 3_600_000): Promise<void> {
    const end = this.time + limitMs;
    for (;;) {
      await flush();
      const next = this.timers.sort((a, b) => a.due - b.due)[0];
      if (next === undefined || next.due > end) return;
      await this.advance(next.due - this.time);
    }
  }

  get sleepers(): number {
    return this.timers.length;
  }
}

/** One that follows the timers of the test, which fakes them: `time` is what it said at their start. */
export class TimerClock extends FakeClock {
  override readonly now = (): number => this.time + performance.now();

  override readonly sleep = defaultSleep;
}

/** Lets pending promise callbacks run. */
export async function flush(): Promise<void> {
  for (let i = 0; i < 20; i++) await Promise.resolve();
}
