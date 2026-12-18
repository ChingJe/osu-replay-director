/**
 * The smoke test's check for processes the run left in the package's folder: it finds a process
 * by the folder its executable is in, ends that one by its id, and leaves a same-named program
 * from another folder alone.
 */
import { spawn } from 'node:child_process';
import { copyFileSync, mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { checkNothingLeft, processesUnder } from '../smoke-leftovers.mjs';

const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

const folders: string[] = [];
const started: number[] = [];
afterEach(() => {
  for (const pid of started.splice(0)) {
    try {
      process.kill(pid, 'SIGKILL');
    } catch {
      // Ended already.
    }
  }
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true });
});

/** A copy of Node in a new folder, running a script that waits; the folder and the process id. */
function startCopy(): { folder: string; pid: number } {
  const folder = mkdtempSync(path.join(os.tmpdir(), 'ord-leftover-test-'));
  folders.push(folder);
  const copy = path.join(folder, 'package-program');
  copyFileSync(process.execPath, copy);
  const child = spawn(copy, ['-e', 'setInterval(() => {}, 1000)'], {
    stdio: 'ignore',
    windowsHide: true,
  });
  started.push(child.pid!);
  return { folder, pid: child.pid! };
}

describe.skipIf(process.platform === 'win32')('the leftover check', () => {
  it('finds a process by its folder, fails the run and ends that process only', async () => {
    const mine = startCopy();
    const other = startCopy();
    expect(processesUnder(mine.folder).map((entry) => entry.pid)).toEqual([mine.pid]);

    const checks: Array<[boolean, string]> = [];
    await checkNothingLeft(mine.folder, 'in the test', (ok, what) => checks.push([ok, what]), 200);
    expect(checks).toHaveLength(1);
    expect(checks[0]![0]).toBe(false);
    expect(checks[0]![1]).toContain(String(mine.pid));
    await expect.poll(() => alive(mine.pid), { timeout: 5000 }).toBe(false);
    expect(alive(other.pid)).toBe(true);
  });

  it('passes when nothing of the folder runs', async () => {
    const folder = mkdtempSync(path.join(os.tmpdir(), 'ord-leftover-test-'));
    folders.push(folder);
    const checks: Array<[boolean, string]> = [];
    await checkNothingLeft(folder, 'in the test', (ok, what) => checks.push([ok, what]), 200);
    expect(checks).toEqual([[true, 'no process of the package is left in the test']]);
  });
});
