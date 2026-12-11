// Checks of the helpers the end-to-end tests of files in use rely on: finding the processes of a
// program by what their command line says, and holding a file open against everyone else (which
// only locks anything on Windows).
import { spawn } from 'node:child_process';
import { mkdtemp, rename, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { HOLDS_LOCK, holdFileOpen } from '../test-support/file-hold.ts';
import {
  parseWindowsList,
  programProcesses,
  windowsListCommand,
} from '../test-support/processes.ts';
import { until } from './launch.ts';

let folder = '';

afterEach(async () => {
  if (folder !== '') await rm(folder, { recursive: true, force: true });
  folder = '';
});

/**
 * One listing on Windows takes a second or two when the machine is busy and is ended after 15 s,
 * so polling that often only piles queries up: the wait below asks once a second there.
 */
const POLL_MS = process.platform === 'win32' ? 1000 : 200;

describe('windowsListCommand', () => {
  it('asks for one program by the name of its file and nothing else', () => {
    expect(windowsListCommand('node')).toContain('-Filter "Name=\'node.exe\'"');
    expect(windowsListCommand('FFmpeg.exe')).toContain("Name='FFmpeg.exe'");
  });

  it('refuses a name that could leave the quoted query', () => {
    for (const bad of ["no'de", 'a"b', 'a b', 'a;b', '', 'a$(b)'])
      expect(() => windowsListCommand(bad)).toThrow('Not a program name');
  });
});

describe('parseWindowsList', () => {
  it('reads no process, one process (an object) and several (an array)', () => {
    const one = { ProcessId: 4, Name: 'node.exe', CommandLine: 'node a' };
    expect(parseWindowsList('')).toEqual([]);
    expect(parseWindowsList(' \r\n')).toEqual([]);
    expect(parseWindowsList(JSON.stringify(one))).toEqual([
      { pid: 4, name: 'node.exe', commandLine: 'node a' },
    ]);
    expect(
      parseWindowsList(JSON.stringify([one, { ...one, ProcessId: 5, CommandLine: null }])),
    ).toEqual([
      { pid: 4, name: 'node.exe', commandLine: 'node a' },
      { pid: 5, name: 'node.exe', commandLine: '' },
    ]);
  });
});

describe('programProcesses', () => {
  it(
    'finds a running program by its name and a word of its command line, and not after it ends',
    async () => {
      const marker = `ord-process-marker-${process.pid}-${Date.now()}`;
      const child = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)', marker], {
        stdio: 'ignore',
        windowsHide: true,
      });
      try {
        const found = await until(
          () => programProcesses('node', marker),
          (list) => list.length > 0,
          { timeoutMs: 20_000, intervalMs: POLL_MS },
        );
        expect(found.map((entry) => entry.pid)).toEqual([child.pid]);
        // Neither another program's name nor another word finds it.
        expect(await programProcesses('ffmpeg', marker)).toEqual([]);
        expect(await programProcesses('node', `${marker}-other`)).toEqual([]);
        // The name may be given with its `.exe`, in any case.
        expect((await programProcesses('NODE.exe', marker)).map((entry) => entry.pid)).toEqual([
          child.pid,
        ]);
      } finally {
        const ended = new Promise<void>((resolve) => child.once('exit', () => resolve()));
        child.kill();
        await ended;
      }
      expect(await programProcesses('node', marker)).toEqual([]);
    },
    // The wait (20 s) plus the listings around it (15 s each at most) with room to spare.
    90_000,
  );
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
