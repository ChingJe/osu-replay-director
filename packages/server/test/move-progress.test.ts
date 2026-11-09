import type { MoveProgress } from '@ord/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PhaseReporter } from '../src/library/move-progress.ts';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('PhaseReporter', () => {
  it('reports at most once per interval, and the last file of the phase', () => {
    let now = 1_000;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    const seen: MoveProgress[] = [];
    const reporter = new PhaseReporter('copy', 4, 40, (progress) => seen.push(progress));
    reporter.step(10);
    now += 10;
    reporter.step(10);
    now += 10;
    reporter.step(10);
    // Only the first was reported so far: the others came within the interval.
    expect(seen.map((progress) => progress.done)).toEqual([1]);
    now += 10;
    reporter.step(10);
    expect(seen.map((progress) => progress.done)).toEqual([1, 4]);
    expect(seen.at(-1)).toEqual({ phase: 'copy', done: 4, total: 4, bytes: 40, totalBytes: 40 });
    // The phase is complete: ending it adds nothing.
    reporter.end();
    expect(seen).toHaveLength(2);
  });

  it('reports an empty phase when it ends', () => {
    const seen: MoveProgress[] = [];
    new PhaseReporter('remove', 0, 0, (progress) => seen.push(progress)).end();
    expect(seen).toEqual([{ phase: 'remove', done: 0, total: 0, bytes: 0, totalBytes: 0 }]);
  });

  it('reports a phase that ended early', () => {
    let now = 0;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    const seen: MoveProgress[] = [];
    const reporter = new PhaseReporter('verify', 3, 30, (progress) => seen.push(progress));
    reporter.step(10);
    now += 1;
    reporter.step(10);
    reporter.end();
    expect(seen.map((progress) => progress.done)).toEqual([1, 2]);
  });
});
