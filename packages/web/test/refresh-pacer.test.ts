import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MAX_DEFERRAL_MS, RefreshPacer, SCROLL_QUIET_MS } from '../src/shell/refresh-pacer.ts';

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

function pacer(): { pacer: RefreshPacer; runs: () => number } {
  let runs = 0;
  return {
    pacer: new RefreshPacer(
      () => void runs++,
      () => Date.now(),
    ),
    runs: () => runs,
  };
}

describe('RefreshPacer', () => {
  it('refreshes at once when nothing is being scrolled', () => {
    const { pacer: p, runs } = pacer();
    vi.advanceTimersByTime(10_000);
    p.request();
    expect(runs()).toBe(1);
  });

  it('waits until the scrolling has stopped, then refreshes once', () => {
    const { pacer: p, runs } = pacer();
    p.scrolled();
    p.request();
    p.request();
    expect(runs()).toBe(0);
    // Still scrolling: the quiet time starts again.
    vi.advanceTimersByTime(SCROLL_QUIET_MS - 50);
    p.scrolled();
    vi.advanceTimersByTime(SCROLL_QUIET_MS - 1);
    expect(runs()).toBe(0);
    vi.advanceTimersByTime(1);
    expect(runs()).toBe(1);
    vi.advanceTimersByTime(60_000);
    expect(runs()).toBe(1);
  });

  it('does not wait longer than the deferral limit for a scroll that never stops', () => {
    const { pacer: p, runs } = pacer();
    p.request();
    expect(runs()).toBe(1);
    p.scrolled();
    p.request();
    for (let t = 0; t < MAX_DEFERRAL_MS - 100; t += 100) {
      vi.advanceTimersByTime(100);
      p.scrolled();
    }
    expect(runs()).toBe(1);
    vi.advanceTimersByTime(100);
    expect(runs()).toBe(2);
  });

  it('refreshes again for a request made after the last one ran', () => {
    const { pacer: p, runs } = pacer();
    p.scrolled();
    p.request();
    vi.advanceTimersByTime(SCROLL_QUIET_MS);
    expect(runs()).toBe(1);
    p.request();
    expect(runs()).toBe(2);
  });

  it('runs nothing after it was disposed', () => {
    const { pacer: p, runs } = pacer();
    p.scrolled();
    p.request();
    p.dispose();
    vi.advanceTimersByTime(60_000);
    expect(runs()).toBe(0);
  });
});
