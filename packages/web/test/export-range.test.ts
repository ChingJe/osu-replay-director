import { describe, expect, it } from 'vitest';
import { frameTime } from '@ord/core';
import { markedRange, rangeOnGrid } from '../src/export-ui/export-range.ts';

describe('the marks as a range', () => {
  const end = 30_000;
  it('is null without marks, or when they leave nothing', () => {
    expect(markedRange({ in: null, out: null, end })).toBeNull();
    expect(markedRange({ in: 5000, out: 5000, end })).toBeNull();
    expect(markedRange({ in: 40_000, out: null, end })).toBeNull();
  });

  it('takes the start or the end of the video for a mark that is not set', () => {
    expect(markedRange({ in: 2000, out: null, end })).toEqual({ start: 2000, end });
    expect(markedRange({ in: null, out: 4000, end })).toEqual({ start: 0, end: 4000 });
    expect(markedRange({ in: 1000, out: 99_000, end })).toEqual({ start: 1000, end });
  });
});

describe('a range on the frame grid of the video written', () => {
  // The project's marks are on its 60 fps grid; the video can be written at 30 fps.
  const odd60 = frameTime(661, 60);

  it('keeps a start that is on the grid', () => {
    const { range, moved } = rangeOnGrid({ start: frameTime(660, 60), end: 13_000 }, 30, 28_600);
    expect(moved).toBe(false);
    expect(range.start).toBeCloseTo(frameTime(660, 60), 6);
  });

  it('moves a start on an odd 60 fps frame to the next frame at 30 fps, never before In', () => {
    const { range, moved } = rangeOnGrid({ start: odd60, end: 13_000 }, 30, 28_600);
    expect(moved).toBe(true);
    expect(range.start).toBeCloseTo(frameTime(331, 30), 6);
    expect(range.start).toBeGreaterThanOrEqual(odd60);
    // The job's check: the start is a whole number of frames.
    const frames = (range.start * 30) / 1000;
    expect(Math.abs(frames - Math.round(frames))).toBeLessThan(1e-6);
    expect(range.end).toBe(13_000);
  });

  it('is on the grid again at 60 fps, and keeps at least a frame and the video’s end', () => {
    expect(rangeOnGrid({ start: odd60, end: 13_000 }, 60, 28_600).moved).toBe(false);
    const tiny = rangeOnGrid({ start: odd60, end: odd60 + 1 }, 30, 28_600).range;
    expect(tiny.end - tiny.start).toBeCloseTo(1000 / 30, 6);
    const late = rangeOnGrid({ start: 28_590, end: 28_600 }, 30, 28_600).range;
    expect(late.start).toBeLessThan(28_600);
    expect(late.end).toBeLessThanOrEqual(28_600);
  });
});
