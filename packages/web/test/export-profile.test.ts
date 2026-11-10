import { afterEach, describe, expect, it, vi } from 'vitest';
import { createProfiler } from '../src/export/export-profile.ts';

afterEach(() => {
  vi.useRealTimers();
});

describe('the export profiler', () => {
  it('does nothing and reports nothing when off', () => {
    const profiler = createProfiler(false);
    profiler.beginFrame(0);
    expect(profiler.time('draw', () => 7)).toBe(7);
    profiler.sendStarted(10);
    expect(profiler.report()).toBeNull();
    expect(profiler.enabled).toBe(false);
  });

  it('records the time of each step by frame, and the frame times', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(0);
    const clock = vi.spyOn(performance, 'now');
    let now = 100;
    clock.mockImplementation(() => now);
    const profiler = createProfiler(true);
    profiler.beginFrame(0);
    profiler.time('draw', () => {
      now += 3;
    });
    await profiler.timeAsync('wait', async () => {
      now += 2;
    });
    profiler.beginFrame(1);
    profiler.time('draw', () => {
      now += 5;
    });
    // A step that ends after its frame moved on is recorded against the frame it belongs to.
    profiler.record(0, 'rtt', 9);
    now += 1;
    const report = profiler.report();
    expect(report?.series).toEqual({
      draw: [3, 5],
      wait: [2, 0],
      rtt: [9, 0],
      frame: [5, 6],
    });
    clock.mockRestore();
  });

  it('records work done for an earlier frame under that frame, and adds up a frame’s own pieces', async () => {
    let now = 0;
    const clock = vi.spyOn(performance, 'now').mockImplementation(() => now);
    const profiler = createProfiler(true);
    profiler.beginFrame(5);
    // Frame 5 is being drawn; this is the read-back of frame 3, twice (two pieces of work).
    profiler.time(
      'read',
      () => {
        now += 4;
      },
      3,
    );
    await profiler.timeAsync(
      'read',
      async () => {
        now += 1;
      },
      3,
    );
    const report = profiler.report();
    expect(report?.series.read).toEqual([0, 0, 0, 5, 0, 0]);
    clock.mockRestore();
  });

  it('counts the sends exactly, and the most that were on their way at once', () => {
    const profiler = createProfiler(true);
    profiler.sendStarted(100);
    profiler.sendStarted(100);
    profiler.sendEnded();
    profiler.sendStarted(50);
    profiler.sendEnded();
    profiler.sendEnded();
    profiler.beginFrame(2);
    expect(profiler.report()?.counters).toEqual({
      frames: 3,
      sends: 3,
      bytes: 250,
      maxInFlight: 2,
    });
  });
});
