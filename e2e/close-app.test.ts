import { spawn } from 'node:child_process';
import type { ElectronApplication } from 'playwright';
import { describe, expect, it, vi } from 'vitest';
import { closeOrKill } from './close-app.ts';

function fakeApp(
  overrides: Partial<Record<'process' | 'close' | 'evaluate', () => unknown>>,
): ElectronApplication {
  return {
    process: () => ({ pid: undefined, kill: vi.fn() }),
    close: () => Promise.resolve(),
    ...overrides,
  } as unknown as ElectronApplication;
}

/** `closeOrKill` of an app whose close never comes back. */
async function closeHung(overrides: Parameters<typeof fakeApp>[0]): Promise<void> {
  vi.useFakeTimers();
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  try {
    const closing = closeOrKill(fakeApp({ close: () => new Promise(() => {}), ...overrides }));
    await vi.advanceTimersByTimeAsync(30_000);
    await closing;
  } finally {
    warn.mockRestore();
    vi.useRealTimers();
  }
}

describe('closeOrKill', () => {
  it('does nothing for an app that has already closed (process() throws)', async () => {
    const close = vi.fn(() => Promise.resolve());
    const app = fakeApp({
      process: () => {
        throw new TypeError("Cannot read properties of undefined (reading '_object')");
      },
      close,
    });
    await expect(closeOrKill(app)).resolves.toBeUndefined();
    expect(close).not.toHaveBeenCalled();
  });

  it('closes a live app without killing it', async () => {
    const kill = vi.fn();
    const close = vi.fn(() => Promise.resolve());
    await closeOrKill(fakeApp({ process: () => ({ pid: undefined, kill }), close }));
    expect(close).toHaveBeenCalledOnce();
    expect(kill).not.toHaveBeenCalled();
  });

  it('ends the app itself and what it started when it hangs, not the shell it was started through', async () => {
    const idle = 'setInterval(() => {}, 1000)';
    const options = `{ stdio: 'inherit', windowsHide: true }`;
    const child = `require('node:child_process').spawn(process.execPath, ['-e', '${idle}'], ${options})`;
    const shell = spawn(process.execPath, ['-e', idle], { stdio: 'ignore', windowsHide: true });
    const real = spawn(process.execPath, ['-e', `${child}; console.log('up'); ${idle}`], {
      stdio: ['ignore', 'pipe', 'ignore'],
      detached: process.platform !== 'win32',
      windowsHide: true,
    });
    try {
      // `close` comes once nothing holds the output any more: neither the process nor its child.
      const ended = new Promise<void>((resolve) => real.once('close', () => resolve()));
      await new Promise<void>((resolve) => real.stdout.once('data', () => resolve()));
      const kill = vi.fn();
      await closeHung({
        process: () => ({ pid: shell.pid, kill }),
        evaluate: async () => real.pid,
      });
      await ended;
      expect(kill).not.toHaveBeenCalled();
      expect([shell.exitCode, shell.signalCode]).toEqual([null, null]);
    } finally {
      shell.kill();
      real.kill();
    }
  });

  it('kills what Playwright started when the app never said its process id', async () => {
    const kill = vi.fn();
    await closeHung({
      process: () => ({ pid: undefined, kill }),
      evaluate: () => new Promise(() => {}),
    });
    expect(kill).toHaveBeenCalledExactlyOnceWith('SIGKILL');
  });
});
