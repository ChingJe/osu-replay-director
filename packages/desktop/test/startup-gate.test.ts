import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  StartupClock,
  StartupTimeoutError,
  createStartupGate,
  withinLimit,
} from '../src/app/startup-gate.ts';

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

describe('withinLimit', () => {
  it('gives the result of work that ends in time, and leaves no timer', async () => {
    await expect(withinLimit(Promise.resolve(5), 'The library', 1000)).resolves.toBe(5);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('passes on the failure of work that fails in time', async () => {
    await expect(
      withinLimit(Promise.reject(new Error('disk')), 'The library', 1000),
    ).rejects.toThrow('disk');
    expect(vi.getTimerCount()).toBe(0);
  });

  it('fails, naming what it waited for, when the work takes longer', async () => {
    const outcome = expect(
      withinLimit(new Promise<never>(() => {}), 'The library', 600_000),
    ).rejects.toThrow('The library did not finish starting within 600 seconds.');
    await vi.advanceTimersByTimeAsync(600_000);
    await outcome;
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('the time a question to the person is open', () => {
  it('counts neither for the limit nor for the gates', async () => {
    const clock = new StartupClock();
    const gate = createStartupGate<string>('The library', 1000, clock);
    const waits = expect(gate.wait()).rejects.toThrow('within 1 seconds');
    const limited = expect(
      withinLimit(new Promise<never>(() => {}), 'The library', 1000, clock),
    ).rejects.toThrow('within 1 seconds');
    await vi.advanceTimersByTimeAsync(400);
    let answer = (_: boolean): void => {};
    const question = clock.outside(() => new Promise<boolean>((resolve) => (answer = resolve)));
    const asked = gate.wait();
    await vi.advanceTimersByTimeAsync(3_600_000);
    expect(vi.getTimerCount()).toBe(0);
    answer(true);
    expect(await question).toBe(true);
    await vi.advanceTimersByTimeAsync(599);
    expect(vi.getTimerCount()).toBe(3);
    await vi.advanceTimersByTimeAsync(1);
    await waits;
    await limited;
    gate.open('ready');
    expect(await asked).toBe('ready');
    expect(vi.getTimerCount()).toBe(0);
  });
});
