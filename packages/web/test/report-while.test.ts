/** A step of an export that reports nothing itself can be cancelled while it is waited for. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { reportWhile } from '../src/export/report-while.ts';

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('waiting for a step of an export', () => {
  it('reports while the step lasts, and no more once it is done', async () => {
    let finish = (_: string): void => {};
    const report = vi.fn(async () => {});
    const waiting = reportWhile(new Promise<string>((resolve) => (finish = resolve)), report);
    await vi.advanceTimersByTimeAsync(1100);
    expect(report).toHaveBeenCalledTimes(4);
    finish('loaded');
    await expect(waiting).resolves.toBe('loaded');
    await vi.advanceTimersByTimeAsync(2000);
    expect(report).toHaveBeenCalledTimes(4);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('ends with the cancel a report tells of, without the step', async () => {
    let cancelled = false;
    const report = vi.fn(async () => {
      if (cancelled) throw new Error('cancelled');
    });
    const waiting = reportWhile(new Promise<string>(() => {}), report);
    const ended = expect(waiting).rejects.toThrow('cancelled');
    await vi.advanceTimersByTimeAsync(600);
    cancelled = true;
    await vi.advanceTimersByTimeAsync(300);
    await ended;
    await vi.advanceTimersByTimeAsync(2000);
    expect(report).toHaveBeenCalledTimes(3);
  });

  it('fails as the step does', async () => {
    const waiting = reportWhile(Promise.reject(new Error('no such file')), async () => {});
    await expect(waiting).rejects.toThrow('no such file');
    expect(vi.getTimerCount()).toBe(0);
  });
});
