import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { LinksUnconfirmed, OrdError } from '@ord/server';
import { failStart } from '../src/app/start-failure.ts';
import type { StartFailureDeps } from '../src/app/start-failure.ts';

/** The calls the failure path makes, in order. */
function setup(overrides: Partial<StartFailureDeps> = {}) {
  const calls: string[] = [];
  const deps: StartFailureDeps = {
    log: {
      error: (message, error) =>
        calls.push(`log: ${message} ${error instanceof Error ? error.message : String(error)}`),
      flush: () => calls.push('flush'),
    },
    logs: '/data/logs',
    closeServices: async () => {
      calls.push('close');
    },
    showError: (title, message) => calls.push(`box: ${title} | ${message}`),
    exit: (outcome) => calls.push(`exit ${outcome}`),
    ...overrides,
  };
  return { calls, deps };
}

describe('failStart', () => {
  it('logs the failure, ends the services, flushes the log, tells the person and exits as failed, in that order', async () => {
    const { calls, deps } = setup();
    await failStart(new Error('The library could not be opened.'), deps);
    expect(calls).toEqual([
      'log: Failed to start The library could not be opened.',
      'close',
      'flush',
      'box: osu-replay-director could not start | The library could not be opened.\n\nThe log files are in /data/logs',
      'exit failed',
    ]);
  });

  it('says what to look at when a folder cannot be used, before what the system said', async () => {
    const { calls, deps } = setup();
    const file = path.join(import.meta.dirname, 'start-failure.test.ts');
    await failStart(await mkdir(path.join(file, 'x')).catch((error: unknown) => error), deps);
    const box = calls.find((call) => call.startsWith('box:'));
    expect(box).toMatch(
      /\| osu-replay-director could not open its folders\. Check that their drive is connected, then start the app again\.\n\nE[A-Z]+: .*mkdir .*\n\nThe log files are in \/data\/logs$/,
    );
  });

  it.each([
    ['ENOSPC', /^The drive .* is full\. Free some space on it, then start the app again\./],
    ['EROFS', /^The drive .* is read-only\. Make it writable, then start the app again\./],
    ['EACCES', /is not allowed to use its folders\. Check their permissions, then/],
    ['EPERM', /is not allowed to use its folders\. Check their permissions, then/],
    ['EIO', /Check that their drive is connected, then start the app again\./],
    ['ECONNREFUSED', /^ECONNREFUSED: x\n\nThe log files are in/],
  ])('says what to do by the code of the system alone (%s)', async (code, told) => {
    const { calls, deps } = setup();
    // The failure of a write has no path.
    await failStart(Object.assign(new Error(`${code}: x`), { code, syscall: 'write' }), deps);
    const box = calls.find((call) => call.startsWith('box:'))!;
    expect(box.replace(/^.*? \| /, '')).toMatch(told);
    expect(box).toContain(`${code}: x`);
  });

  it('says something for an error that has no message, or is no error', async () => {
    for (const error of [new Error(''), '', undefined]) {
      const { calls, deps } = setup();
      await failStart(error, deps);
      const box = calls.find((call) => call.startsWith('box:'));
      expect(box, String(error)).toMatch(/\| \S+/);
    }
    const { calls, deps } = setup();
    await failStart('disk full', deps);
    expect(calls).toContain(
      'box: osu-replay-director could not start | disk full\n\nThe log files are in /data/logs',
    );
  });

  it('exits without a box where there is nobody to tell', async () => {
    const { calls, deps } = setup({ showError: null });
    await failStart(new Error('x'), deps);
    expect(calls.some((call) => call.startsWith('box:'))).toBe(false);
    expect(calls.at(-1)).toBe('exit failed');
  });

  it('goes on to the log, the box and the exit when ending the services fails', async () => {
    const { calls, deps } = setup({
      closeServices: () => Promise.reject(new Error('the helper would not stop')),
    });
    await failStart(new Error('x'), deps);
    expect(calls).toEqual([
      'log: Failed to start x',
      'flush',
      'box: osu-replay-director could not start | x\n\nThe log files are in /data/logs',
      'exit failed',
    ]);
  });

  it('exits without a word when the person chose to quit', async () => {
    const { calls, deps } = setup();
    await failStart(new OrdError('CANCELLED', 'x'), deps);
    expect(calls).toEqual(['close', 'flush', 'exit ok']);
  });

  it('exits as a wrong use when the links of the library were not confirmed', async () => {
    const { calls, deps } = setup({ showError: null });
    await failStart(new LinksUnconfirmed('Open the app once.'), deps);
    expect(calls[0]).toContain('Open the app once.');
    expect(calls.at(-1)).toBe('exit usage');
  });

  it('exits even when the message box fails', async () => {
    const { calls, deps } = setup({
      showError: () => {
        throw new Error('no display');
      },
    });
    await expect(failStart(new Error('x'), deps)).rejects.toThrow('no display');
    expect(calls.at(-1)).toBe('exit failed');
  });
});
