import { afterEach, describe, expect, it, vi } from 'vitest';
import { logToApp, logUncaughtErrors } from '../src/page-log.ts';
import { quietFor } from '../../../test-support/timing.ts';

type Listener = (event: never) => void;

afterEach(() => {
  vi.unstubAllGlobals();
});

/** A `window` whose bridge records what is invoked. */
function bridgeStub(): Array<[string, unknown]> {
  const calls: Array<[string, unknown]> = [];
  vi.stubGlobal('window', {
    ord: {
      invoke: async (channel: string, request: unknown) => {
        calls.push([channel, request]);
        return { ok: true, value: null };
      },
    },
  });
  return calls;
}

describe('the page log', () => {
  it('sends a message with its failure as text to the main process', async () => {
    const calls = bridgeStub();
    logToApp('error', 'It broke', new Error('boom'));
    logToApp('warn', 'Careful');
    await vi.waitFor(() => expect(calls).toHaveLength(2));
    expect(calls[0]![0]).toBe('app.log');
    expect(calls[0]![1]).toMatchObject({ level: 'error', message: 'It broke' });
    expect((calls[0]![1] as { detail: string }).detail).toContain('boom');
    expect(calls[1]![1]).toEqual({ level: 'warn', message: 'Careful', detail: null });
  });

  it('sends what caused the failure too, down to the first cause', async () => {
    const calls = bridgeStub();
    const cause = new Error('The skin is gone', { cause: 'ENOENT' });
    logToApp('error', 'It broke', new Error('boom', { cause }));
    await vi.waitFor(() => expect(calls).toHaveLength(1));
    const { detail } = calls[0]![1] as { detail: string };
    expect(detail).toMatch(/boom[^]*Caused by: Error: The skin is gone[^]*Caused by: ENOENT$/);
  });

  it('cuts a very long message', async () => {
    const calls = bridgeStub();
    logToApp('error', 'x'.repeat(50_000));
    await vi.waitFor(() => expect(calls).toHaveLength(1));
    expect((calls[0]![1] as { message: string }).message.length).toBeLessThanOrEqual(8000);
  });

  it('never throws or rejects when there is no bridge or the call fails', async () => {
    expect(() => logToApp('error', 'no bridge')).not.toThrow();
    vi.stubGlobal('window', {
      ord: {
        invoke: async () => {
          throw new Error('gone');
        },
      },
    });
    const unhandled = vi.fn();
    process.on('unhandledRejection', unhandled);
    try {
      expect(() => logToApp('error', 'failing bridge')).not.toThrow();
      // No unhandled rejection comes of it.
      await quietFor(10);
      expect(unhandled).not.toHaveBeenCalled();
    } finally {
      process.off('unhandledRejection', unhandled);
    }
  });

  it('logs exceptions and rejections nothing handled', async () => {
    const calls = bridgeStub();
    const listeners = new Map<string, Listener>();
    logUncaughtErrors({
      addEventListener: (type: string, listener: Listener) => listeners.set(type, listener),
    } as never);
    listeners.get('error')!({
      message: 'x is not a function',
      filename: 'app.js',
      lineno: 7,
      error: new Error('x is not a function'),
    } as never);
    listeners.get('unhandledrejection')!({ reason: new Error('rejected') } as never);
    await vi.waitFor(() => expect(calls).toHaveLength(2));
    expect((calls[0]![1] as { message: string }).message).toContain(
      'x is not a function (app.js:7)',
    );
    expect((calls[1]![1] as { detail: string }).detail).toContain('rejected');
  });
});
