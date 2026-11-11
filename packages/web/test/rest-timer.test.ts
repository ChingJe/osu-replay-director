import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RestTimer } from '../src/studio/preview/rest-timer.ts';

describe('the rest timer', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('runs once, after the changes have stopped for the rest', () => {
    const run = vi.fn();
    const timer = new RestTimer(300, run);
    // A fader dragged for a second: a change every 50 ms.
    for (let i = 0; i < 20; i++) {
      timer.poke();
      vi.advanceTimersByTime(50);
    }
    expect(run).not.toHaveBeenCalled();
    vi.advanceTimersByTime(249);
    expect(run).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(run).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(5000);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('runs again for a later change, and not at all once cancelled', () => {
    const run = vi.fn();
    const timer = new RestTimer(300, run);
    timer.poke();
    vi.advanceTimersByTime(300);
    timer.poke();
    vi.advanceTimersByTime(300);
    expect(run).toHaveBeenCalledTimes(2);
    timer.poke();
    timer.cancel();
    vi.advanceTimersByTime(1000);
    expect(run).toHaveBeenCalledTimes(2);
  });

  it('runs a waiting call at once when flushed, once, and does nothing when none waits', () => {
    const run = vi.fn();
    const timer = new RestTimer(300, run);
    timer.flush();
    expect(run).not.toHaveBeenCalled();
    timer.poke();
    vi.advanceTimersByTime(100);
    timer.flush();
    expect(run).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(5000);
    timer.flush();
    expect(run).toHaveBeenCalledTimes(1);
  });
});
