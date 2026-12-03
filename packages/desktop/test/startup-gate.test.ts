import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { StartupTimeoutError, createStartupGate } from '../src/app/startup-gate.ts';

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('createStartupGate', () => {
  it('lets a waiter go on when the thing is ready, and gives it the thing', async () => {
    const gate = createStartupGate<string>('The library', 1000);
    const waiter = gate.wait();
    expect(gate.current()).toBeUndefined();
    gate.open('services');
    await expect(waiter).resolves.toBe('services');
    expect(gate.current()).toBe('services');
  });

  it('answers at once once it is open', async () => {
    const gate = createStartupGate<string>('The library', 1000);
    gate.open('services');
    await expect(gate.wait()).resolves.toBe('services');
    // Nothing was left waiting on a timer.
    expect(vi.getTimerCount()).toBe(0);
  });

  it('lets every waiter go on', async () => {
    const gate = createStartupGate<number>('The library', 1000);
    const waiters = [gate.wait(), gate.wait(), gate.wait()];
    gate.open(7);
    await expect(Promise.all(waiters)).resolves.toEqual([7, 7, 7]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('gives up after its time, saying what it waited for', async () => {
    const gate = createStartupGate<string>('The library', 60_000);
    const waiter = gate.wait();
    const outcome = expect(waiter).rejects.toThrow(
      'The library did not finish starting within 60 seconds.',
    );
    await vi.advanceTimersByTimeAsync(59_999);
    expect(vi.getTimerCount()).toBe(1);
    await vi.advanceTimersByTimeAsync(1);
    await outcome;
    await expect(waiter).rejects.toBeInstanceOf(StartupTimeoutError);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('is not open to a waiter that gave up: the thing ready later is for the next waiter', async () => {
    const gate = createStartupGate<string>('The library', 1000);
    const late = gate.wait();
    const outcome = expect(late).rejects.toBeInstanceOf(StartupTimeoutError);
    await vi.advanceTimersByTimeAsync(1000);
    await outcome;
    gate.open('services');
    await expect(gate.wait()).resolves.toBe('services');
  });

  it('keeps the first thing it was opened with', async () => {
    const gate = createStartupGate<string>('The library', 1000);
    gate.open('first');
    gate.open('second');
    await expect(gate.wait()).resolves.toBe('first');
  });
});
