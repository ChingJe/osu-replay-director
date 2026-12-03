import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createStartupGate } from '../src/app/startup-gate.ts';
import type { Dispatch } from '../src/ipc/dispatcher.ts';
import { startupDispatch } from '../src/ipc/startup-dispatch.ts';

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('startupDispatch', () => {
  it('holds a call until the dispatcher is ready, then answers as it does', async () => {
    const gate = createStartupGate<Dispatch>('The application', 60_000);
    const dispatch = startupDispatch(gate);
    const calls: unknown[][] = [];
    let answered = false;
    const answer = dispatch('app.info', {}).then((result) => {
      answered = true;
      return result;
    });
    await vi.advanceTimersByTimeAsync(10_000);
    expect(answered).toBe(false);
    gate.open(async (channel, request) => {
      calls.push([channel, request]);
      return { ok: true, value: 'real' };
    });
    expect(await answer).toEqual({ ok: true, value: 'real' });
    expect(calls).toEqual([['app.info', {}]]);
  });

  it('passes every call straight through once it is ready', async () => {
    const gate = createStartupGate<Dispatch>('The application', 60_000);
    gate.open(async (channel) => ({ ok: true, value: channel }));
    const dispatch = startupDispatch(gate);
    expect(await dispatch('a', {})).toEqual({ ok: true, value: 'a' });
    expect(await dispatch('b', {})).toEqual({ ok: true, value: 'b' });
  });

  it('answers with an error that says what it waited for, when the wait runs out', async () => {
    const gate = createStartupGate<Dispatch>('The application', 60_000);
    const answer = startupDispatch(gate)('app.info', {});
    await vi.advanceTimersByTimeAsync(60_000);
    expect(await answer).toEqual({
      ok: false,
      error: {
        code: 'INTERNAL',
        message: 'The application did not finish starting within 60 seconds.',
      },
    });
  });

  it('serves the calls that come after a timeout once the dispatcher is ready', async () => {
    const gate = createStartupGate<Dispatch>('The application', 1000);
    const first = startupDispatch(gate)('app.info', {});
    await vi.advanceTimersByTimeAsync(1000);
    expect((await first).ok).toBe(false);
    gate.open(async () => ({ ok: true, value: 1 }));
    expect(await startupDispatch(gate)('app.info', {})).toEqual({ ok: true, value: 1 });
  });
});
