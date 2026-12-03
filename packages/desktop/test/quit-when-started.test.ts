import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { quitWhenStarted } from '../src/windows/quit-flow.ts';

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

function setup(started: () => boolean) {
  const calls: string[] = [];
  const options = {
    boundMs: 10_000,
    started,
    quit: () => calls.push('quit'),
    exit: (code: number) => calls.push(`exit ${code}`),
  };
  return { calls, options };
}

describe('quitWhenStarted', () => {
  it('quits the ordinary way, which ends the services, once the start has ended in time', async () => {
    let done = false;
    const { calls, options } = setup(() => done);
    let finish: () => void = () => {};
    quitWhenStarted(new Promise<void>((resolve) => (finish = resolve)), options);
    await vi.advanceTimersByTimeAsync(5000);
    expect(calls).toEqual([]);
    done = true;
    finish();
    await vi.advanceTimersByTimeAsync(0);
    expect(calls).toEqual(['quit']);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('exits as it is when the start does not end within the bound', async () => {
    const { calls, options } = setup(() => false);
    quitWhenStarted(new Promise<void>(() => {}), options);
    await vi.advanceTimersByTimeAsync(9999);
    expect(calls).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(calls).toEqual(['exit 0']);
  });

  it('leaves a start that failed to whoever started it', async () => {
    const { calls, options } = setup(() => false);
    quitWhenStarted(Promise.reject(new Error('disk')), options);
    await vi.advanceTimersByTimeAsync(20_000);
    expect(calls).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
  });
});
