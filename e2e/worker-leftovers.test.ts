import { spawn } from 'node:child_process';
import { once } from 'node:events';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { watchLeftovers } from '../test-support/worker-leftovers.ts';

const NAME = 'LEFTOVER_OF_A_TEST';

/** A program that runs until it is stopped. */
const runForLong = () =>
  spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)', 'marked'], {
    stdio: 'ignore',
    windowsHide: true,
  });

afterEach(() => {
  delete process.env[NAME];
});

describe('what a test file leaves in its worker', () => {
  it('is nothing when all was put back and the programs have ended', async () => {
    const watch = watchLeftovers();
    process.env[NAME] = 'set';
    delete process.env[NAME];
    const child = runForLong();
    await once(child, 'spawn');
    child.kill();
    expect(await watch.finish()).toEqual([]);
  });

  it('is a program that still runs, which is then stopped', async () => {
    const watch = watchLeftovers();
    const child = runForLong();
    await once(child, 'spawn');
    const ended = once(child, 'exit');
    const left = await watch.finish(50);
    expect(left).toHaveLength(1);
    expect(left[0]).toContain(`process ${child.pid}: `);
    expect(left[0]).toContain('marked');
    await ended;
  });

  it('is not a program that could not be started, or one of before', async () => {
    const before = runForLong();
    await once(before, 'spawn');
    try {
      const watch = watchLeftovers();
      const missing = spawn(path.join(os.tmpdir(), 'ord-no-such-program'), { windowsHide: true });
      await once(missing, 'error');
      expect(await watch.finish(50)).toEqual([]);
    } finally {
      before.kill('SIGKILL');
    }
  });

  it('is a variable set, changed or removed, named without its value and put back', async () => {
    process.env[NAME] = 'first';
    const changed = watchLeftovers();
    process.env[NAME] = 'second';
    expect(await changed.finish()).toEqual([`the environment variable ${NAME}`]);
    expect(process.env[NAME]).toBe('first');

    const removed = watchLeftovers();
    delete process.env[NAME];
    expect(await removed.finish()).toEqual([`the environment variable ${NAME}`]);
    expect(process.env[NAME]).toBe('first');

    delete process.env[NAME];
    const added = watchLeftovers();
    process.env[NAME] = 'third';
    expect(await added.finish()).toEqual([`the environment variable ${NAME}`]);
    expect(process.env[NAME]).toBeUndefined();
  });

  it('is the working folder', async () => {
    const watch = watchLeftovers();
    const cwd = vi.spyOn(process, 'cwd').mockReturnValue(os.tmpdir());
    const back = vi.spyOn(process, 'chdir').mockImplementation(() => {});
    try {
      expect(await watch.finish()).toEqual([`the working folder ${os.tmpdir()}`]);
      expect(back).toHaveBeenCalledOnce();
    } finally {
      cwd.mockRestore();
      back.mockRestore();
    }
  });
});
