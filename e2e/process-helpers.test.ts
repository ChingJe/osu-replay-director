import { untilValue } from './timing.ts';
// Checks of the helpers the end-to-end tests of files in use rely on: finding the processes of a
// program by what their command line says, and holding a file open against everyone else (which
// only locks anything on Windows).
import { spawn } from 'node:child_process';
import { mkdtemp, rename, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { HOLDS_LOCK, holdFileOpen } from '../test-support/file-hold.ts';
import { programProcesses } from '../test-support/processes.ts';

let folder = '';

afterEach(async () => {
  if (folder !== '') await rm(folder, { recursive: true, force: true });
  folder = '';
});

describe('programProcesses', () => {
  it('finds a running program by its name and a word of its command line, and not after it ends', async () => {
    const marker = `ord-process-marker-${process.pid}-${Date.now()}`;
    const child = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)', marker], {
      stdio: 'ignore',
      windowsHide: true,
    });
    try {
      const found = await untilValue(
        async () => programProcesses('node', marker),
        (list) => list.length > 0,
        { timeoutMs: 20_000, intervalMs: 200 },
      );
      expect(found.map((entry) => entry.pid)).toEqual([child.pid]);
      // Neither another program's name nor another word finds it.
      expect(programProcesses('ffmpeg', marker)).toEqual([]);
      expect(programProcesses('node', `${marker}-other`)).toEqual([]);
    } finally {
      const ended = new Promise<void>((resolve) => child.once('exit', () => resolve()));
      child.kill();
      await ended;
    }
    expect(programProcesses('node', marker)).toEqual([]);
  });
});

describe('holdFileOpen', () => {
  it.skipIf(!HOLDS_LOCK)(
    'keeps others from renaming and writing the file until it is let go',
    async () => {
      folder = await mkdtemp(path.join(os.tmpdir(), 'ord-hold-'));
      const file = path.join(folder, 'held.bin');
      await writeFile(file, 'data');
      const hold = await holdFileOpen(file);
      try {
        await expect(rename(file, `${file}.moved`)).rejects.toMatchObject({
          code: expect.stringMatching(/^(EBUSY|EPERM|EACCES)$/),
        });
        await expect(writeFile(file, 'other')).rejects.toBeDefined();
      } finally {
        await hold.release();
      }
      await rename(file, `${file}.moved`);
      await writeFile(`${file}.moved`, 'other');
    },
    60_000,
  );

  it.skipIf(HOLDS_LOCK)('holds nothing where open files do not lock others out', async () => {
    folder = await mkdtemp(path.join(os.tmpdir(), 'ord-hold-'));
    const file = path.join(folder, 'held.bin');
    await writeFile(file, 'data');
    const hold = await holdFileOpen(file);
    await rename(file, `${file}.moved`);
    await hold.release();
  });
});
