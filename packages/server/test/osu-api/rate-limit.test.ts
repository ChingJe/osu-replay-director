import { describe, expect, it, vi } from 'vitest';
import { OSU_API_DOWNLOAD_INTERVAL_MS, OSU_API_REQUESTS_PER_MINUTE } from '@ord/core';
import { OrdError } from '../../src/errors.ts';
import { RateLimiter } from '../../src/osu-api/rate-limit.ts';
import { FakeClock, flush } from './fake-clock.ts';

const DOWNLOAD = { name: 'download', intervalMs: OSU_API_DOWNLOAD_INTERVAL_MS };

function setup(maxWaitMs = 60_000) {
  const clock = new FakeClock();
  const limiter = new RateLimiter({
    perMinute: OSU_API_REQUESTS_PER_MINUTE,
    maxWaitMs,
    now: clock.now,
    sleep: clock.sleep,
  });
  /** Acquires and records when the request was let through (relative to the start). */
  const start = clock.time;
  const sentAt: number[] = [];
  const send = (kind?: typeof DOWNLOAD, signal?: AbortSignal) =>
    limiter.acquire(kind, signal).then(() => {
      sentAt.push(clock.time - start);
    });
  return { clock, limiter, send, sentAt };
}

/** The most send times in any half-open window of 60 s. */
function busiestMinute(times: readonly number[]): number {
  return Math.max(0, ...times.map((t) => times.filter((u) => u >= t && u < t + 60_000).length));
}

describe('RateLimiter', () => {
  it('lets 30 requests through at once and holds the 31st for a minute', async () => {
    const { clock, limiter, send, sentAt } = setup();
    const all = Array.from({ length: 31 }, () => send());
    await flush();
    expect(sentAt).toHaveLength(30);
    expect(limiter.sentLastMinute()).toBe(30);
    await clock.advance(59_999);
    expect(sentAt).toHaveLength(30);
    await clock.advance(1);
    await Promise.all(all);
    expect(sentAt[30]).toBe(60_000);
  });

  it('never sends more than 30 in any 60 seconds, whatever the pattern', async () => {
    const { clock, send, sentAt } = setup();
    const pending: Promise<void>[] = [];
    // Bursts and trickles over ten minutes, each request asked for when its turn could come.
    for (let i = 0; i < 200; i++) {
      pending.push(send().catch(() => {}));
      await clock.advance(i % 7 === 0 ? 0 : (i * 1931) % 4000);
    }
    await clock.runAll();
    await Promise.all(pending);
    expect(sentAt.length).toBeGreaterThan(60);
    expect(busiestMinute(sentAt)).toBe(30);
  });

  it('keeps the order requests came in', async () => {
    const { clock, limiter } = setup();
    const order: number[] = [];
    const all = Array.from({ length: 40 }, (_, i) => limiter.acquire().then(() => order.push(i)));
    await clock.runAll();
    await Promise.all(all);
    expect(order).toEqual(Array.from({ length: 40 }, (_, i) => i));
  });

  it('spaces downloads by their interval, without slowing other requests', async () => {
    const { clock, send, sentAt } = setup();
    const all = [send(DOWNLOAD), send(), send(DOWNLOAD), send(DOWNLOAD)];
    await clock.runAll();
    await Promise.all(all);
    expect(sentAt).toEqual([0, 0, 6500, 13_000]);
  });

  it('holds a request behind a waiting download (first come, first served)', async () => {
    const { clock, send, sentAt } = setup();
    const all = [send(DOWNLOAD), send(DOWNLOAD), send()];
    await clock.runAll();
    await Promise.all(all);
    expect(sentAt).toEqual([0, 6500, 6500]);
  });

  it('fails at once when the wait would be longer than the longest wait', async () => {
    const { clock, limiter, send } = setup();
    const first = Array.from({ length: 60 }, () => send());
    await flush();
    // 30 sent now and 30 waiting for the next minute: the next would wait two minutes.
    const late = limiter.acquire();
    await expect(late).rejects.toBeInstanceOf(OrdError);
    await expect(late).rejects.toMatchObject({ code: 'API_RATE_LIMITED' });
    expect(limiter.sentLastMinute()).toBe(30);
    await clock.runAll();
    await Promise.all(first);
  });

  it('lets a patient request wait for our own limit however long', async () => {
    const { clock, limiter, send } = setup();
    const first = Array.from({ length: 60 }, () => send());
    await flush();
    const start = clock.time;
    const patient = limiter.acquire(undefined, undefined, true).then(() => clock.time);
    await clock.runAll();
    await Promise.all(first);
    expect((await patient) - start).toBe(120_000);
  });

  it('refuses a patient request at once for a long pause, waiting or new', async () => {
    const { limiter, send } = setup();
    void Array.from({ length: 30 }, () => send());
    await flush();
    const waiting = limiter.acquire(undefined, undefined, true);
    limiter.pauseFor(90_000);
    const refused = {
      code: 'API_RATE_LIMITED',
      message: 'Too many osu! API requests; the next one could be sent in 90 s. Try again later.',
    };
    await expect(waiting).rejects.toMatchObject(refused);
    await expect(limiter.acquire(undefined, undefined, true)).rejects.toMatchObject(refused);
  });

  it('lets a patient request sit through a pause no longer than the usual wait', async () => {
    const { clock, limiter } = setup();
    const start = clock.time;
    limiter.pauseFor(60_000);
    const patient = limiter.acquire(undefined, undefined, true).then(() => clock.time);
    await clock.runAll();
    expect((await patient) - start).toBe(60_000);
  });

  it('does not count a request whose signal aborts while it waits', async () => {
    const { clock, limiter, send, sentAt } = setup();
    await Promise.all(Array.from({ length: 30 }, () => send()));
    const controller = new AbortController();
    const reason = new Error('cancelled');
    const aborted = limiter.acquire(undefined, controller.signal);
    const after = send();
    await clock.advance(1000);
    controller.abort(reason);
    await expect(aborted).rejects.toBe(reason);
    await clock.runAll();
    await after;
    expect(sentAt).toHaveLength(31);
    expect(sentAt[30]).toBe(60_000);
  });

  it('rejects a request whose signal has already aborted', async () => {
    const { limiter } = setup();
    const controller = new AbortController();
    controller.abort(new Error('gone'));
    await expect(limiter.acquire(undefined, controller.signal)).rejects.toThrow('gone');
    expect(limiter.sentLastMinute()).toBe(0);
  });

  it('holds every request until a pause ends', async () => {
    const { clock, limiter, send, sentAt } = setup();
    await send();
    limiter.pauseFor(20_000);
    const all = [send(), send()];
    await clock.advance(19_999);
    expect(sentAt).toEqual([0]);
    await clock.advance(1);
    await Promise.all(all);
    expect(sentAt).toEqual([0, 20_000, 20_000]);
  });

  it('extends the wait of requests already waiting when a pause comes', async () => {
    const { clock, limiter, send, sentAt } = setup();
    await Promise.all(Array.from({ length: 30 }, () => send()));
    const waiting = send();
    await clock.advance(10_000);
    // Exactly the longest wait from now: the request keeps waiting.
    limiter.pauseFor(60_000);
    await clock.runAll();
    await waiting;
    expect(sentAt[30]).toBe(70_000);
  });

  it('fails the requests a pause would keep waiting longer than the longest wait', async () => {
    const { clock, limiter, send, sentAt } = setup();
    await Promise.all(Array.from({ length: 30 }, () => send()));
    const waiting = [send(), send()];
    await clock.advance(10_000);
    limiter.pauseFor(60_001);
    for (const request of waiting) {
      await expect(request).rejects.toMatchObject({ code: 'API_RATE_LIMITED' });
    }
    expect(limiter.sentLastMinute()).toBe(30);
    // Once the pause is over, requests go out again.
    await clock.advance(60_001);
    await send();
    expect(sentAt).toHaveLength(31);
    expect(sentAt[30]).toBe(70_001);
  });

  it('fails only the requests that a pause pushes past the longest wait', async () => {
    const { clock, limiter, send, sentAt } = setup();
    const downloads = [send(DOWNLOAD), send(DOWNLOAD), send(DOWNLOAD)];
    await flush();
    expect(sentAt).toEqual([0]);
    // The second would go out at 54,000 and the third at 60,500: only the third waits too long.
    limiter.pauseFor(54_000);
    await expect(downloads[2]).rejects.toMatchObject({ code: 'API_RATE_LIMITED' });
    await clock.runAll();
    await Promise.all(downloads.slice(0, 2));
    expect(sentAt).toEqual([0, 54_000]);
  });

  it('fails at once during a pause longer than the longest wait', async () => {
    const { limiter } = setup();
    limiter.pauseFor(61_000);
    await expect(limiter.acquire()).rejects.toMatchObject({ code: 'API_RATE_LIMITED' });
  });

  it('does not wait longer than a minute when the computer’s clock is set back', async () => {
    let time = Date.now();
    const clock = vi.spyOn(Date, 'now').mockImplementation(() => time);
    try {
      const limiter = new RateLimiter({ perMinute: 2, maxWaitMs: 0 });
      await limiter.acquire();
      await limiter.acquire(DOWNLOAD);
      time -= 3600_000;
      expect(limiter.sentLastMinute()).toBe(2);
      const refused: unknown = await limiter.acquire(DOWNLOAD).catch((error: unknown) => error);
      const seconds = Number(/in (\d+) s/.exec((refused as OrdError).message)?.[1]);
      expect(seconds).toBeGreaterThan(0);
      expect(seconds).toBeLessThanOrEqual(60);
    } finally {
      clock.mockRestore();
    }
  });

  it('counts only the last 60 seconds', async () => {
    const { clock, limiter, send } = setup();
    await send();
    await clock.advance(30_000);
    await send();
    expect(limiter.sentLastMinute()).toBe(2);
    await clock.advance(30_000);
    expect(limiter.sentLastMinute()).toBe(1);
    await clock.advance(30_000);
    expect(limiter.sentLastMinute()).toBe(0);
  });

  it('waits for real with the default sleep', async () => {
    const limiter = new RateLimiter({ perMinute: 10, maxWaitMs: 1000 });
    const kind = { name: 'download', intervalMs: 50 };
    await limiter.acquire(kind);
    const first = Date.now();
    await limiter.acquire(kind);
    expect(Date.now() - first).toBeGreaterThanOrEqual(45);
  });
});
