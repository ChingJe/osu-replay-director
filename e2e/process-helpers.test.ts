// Checks of the helpers the end-to-end tests of files in use rely on: finding the processes of a
// program by what their command line says, and holding a file open against everyone else (which
// only locks anything on Windows).
import { spawn } from 'node:child_process';
import { mkdtemp, rename, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { HOLDS_LOCK, holdFileOpen } from './file-hold.ts';
import {
  MAX_LISTING_MS,
  ProcessListTimeoutError,
  listWithRetry,
  listingError,
  matchProcesses,
  parseWindowsList,
  programProcesses,
  runningProcesses,
  windowsListCommand,
} from './processes.ts';
import { untilValue } from './timing.ts';

let folder = '';

afterEach(async () => {
  if (folder !== '') await rm(folder, { recursive: true, force: true });
  folder = '';
});

/** How long the test waits for the program it started to be listed. */
const WAIT_MS = 20_000;

/**
 * One listing on Windows takes a second or two when the machine is busy, so asking more often
 * only piles queries up.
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
    const one = { ProcessId: 4, ParentProcessId: 2, Name: 'node.exe', CommandLine: 'node a' };
    expect(parseWindowsList('')).toEqual([]);
    expect(parseWindowsList(' \r\n')).toEqual([]);
    expect(parseWindowsList(JSON.stringify(one))).toEqual([
      { pid: 4, parent: 2, name: 'node.exe', commandLine: 'node a' },
    ]);
    expect(
      parseWindowsList(JSON.stringify([one, { ...one, ProcessId: 5, CommandLine: null }])),
    ).toEqual([
      { pid: 4, parent: 2, name: 'node.exe', commandLine: 'node a' },
      { pid: 5, parent: 2, name: 'node.exe', commandLine: '' },
    ]);
  });
});

describe('listingError', () => {
  // The failures are the ones `execFile` reports on Windows for each case.
  it('tells a listing that was ended for time from one that failed', () => {
    const ended = { message: 'Command failed', killed: true, signal: 'SIGTERM' as const };
    expect(listingError(ended, '')).toBeInstanceOf(ProcessListTimeoutError);
    for (const failed of [
      { message: 'Command failed', killed: false, signal: null },
      { message: 'stdout maxBuffer length exceeded' },
      { message: 'spawn powershell.exe ENOENT' },
    ]) {
      const error = listingError(failed, 'what PowerShell said');
      expect(error).not.toBeInstanceOf(ProcessListTimeoutError);
      expect(error.message).toContain(failed.message);
      expect(error.message).toContain('what PowerShell said');
    }
  });
});

describe('listWithRetry', () => {
  const timeout = (): Error => new ProcessListTimeoutError(7_500);

  it('asks again when a listing was ended for time, up to the fourth time', async () => {
    const answers = [timeout(), timeout(), timeout(), 'fine'];
    let asked = 0;
    const run = async (): Promise<string> => {
      const next = answers[asked++]!;
      if (next instanceof Error) throw next;
      return next;
    };
    expect(await listWithRetry(run)).toBe('fine');
    expect(asked).toBe(4);
  });

  it('fails with the timeout after the fourth attempt', async () => {
    let asked = 0;
    const run = async (): Promise<string> => {
      asked++;
      throw timeout();
    };
    const failure = await listWithRetry(run).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(ProcessListTimeoutError);
    expect((failure as Error).message).toContain('timed out after 7500 ms');
    expect(asked).toBe(4);
    expect(MAX_LISTING_MS).toBe(30_000);
  });

  it('does not ask again after any other error', async () => {
    let asked = 0;
    const run = async (): Promise<string> => {
      asked++;
      throw new Error('powershell.exe is missing');
    };
    await expect(listWithRetry(run)).rejects.toThrow('powershell.exe is missing');
    expect(asked).toBe(1);
  });
});

describe('programProcesses', () => {
  it(
    'finds a running program by its name and a word of its command line, and not after it ends',
    async () => {
      const marker = `ord-process-marker-${process.pid}-${process.hrtime.bigint()}`;
      const child = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)', marker], {
        stdio: 'ignore',
        windowsHide: true,
      });
      try {
        // The name may be given with its `.exe`, in any case.
        const found = await untilValue(
          () => programProcesses('NODE.exe', marker),
          (list) => list.length > 0,
          { timeoutMs: WAIT_MS, intervalMs: POLL_MS },
        );
        expect(found.map(({ pid, parent }) => [pid, parent])).toEqual([[child.pid, process.pid]]);
        // One listing answers the rest: the bare name finds it too, and neither another
        // program's name nor another word does.
        const listed = await runningProcesses('node');
        expect(matchProcesses(listed, 'node', marker).map((entry) => entry.pid)).toEqual([
          child.pid,
        ]);
        expect(matchProcesses(listed, 'ffmpeg', marker)).toEqual([]);
        expect(matchProcesses(listed, 'node', `${marker}-other`)).toEqual([]);
      } finally {
        const ended = new Promise<void>((resolve) => child.once('exit', () => resolve()));
        child.kill();
        await ended;
      }
      expect(await programProcesses('node', marker)).toEqual([]);
    },
    // The wait (20 s, and its last listing may start just before it ends), the one listing
    // after it and the one after the program ended: 20 s + 3 x MAX_LISTING_MS, with 10 s to spare.
    WAIT_MS + 3 * MAX_LISTING_MS + 10_000,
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
