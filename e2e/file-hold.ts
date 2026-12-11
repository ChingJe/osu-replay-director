/**
 * Holding a file open the way another program does on Windows: with no sharing at all, so that
 * nobody else can open, rename, move or delete it until it is let go. Node cannot open a file
 * without sharing, so a PowerShell process does and keeps it open until told to let go.
 *
 * Elsewhere an open file does not get in the way of anyone, so nothing can be held: `HOLDS_LOCK`
 * is false and tests of what a lock does skip themselves with that as the reason.
 */
import { spawn } from 'node:child_process';
import type { ChildProcessWithoutNullStreams } from 'node:child_process';

/** Whether {@link holdFileOpen} really keeps others out (only on Windows). */
export const HOLDS_LOCK = process.platform === 'win32';

/** Why a test that needs a lock is skipped where there is none. */
export const NO_LOCK_REASON = 'open files only lock others out on Windows';

/** A file held open; `release` lets it go. */
export interface FileHold {
  release(): Promise<void>;
}

/** The script of the process that holds the file named by `HOLD_FILE_PATH` until a line arrives on its input. */
const HOLD_SCRIPT = [
  "$ErrorActionPreference = 'Stop'",
  "$held = [System.IO.File]::Open($env:HOLD_FILE_PATH, 'Open', 'Read', 'None')",
  "[Console]::Out.WriteLine('held')",
  '[Console]::Out.Flush()',
  '[void][Console]::In.ReadLine()',
  '$held.Close()',
].join('; ');

/** How long the process may take to hold the file (starting PowerShell is slow on a busy machine), ms. */
const HOLD_TIMEOUT_MS = 60_000;

/**
 * Holds `file` open without sharing until `release` is called. Where {@link HOLDS_LOCK} is false
 * the file is not locked and `release` does nothing.
 */
export async function holdFileOpen(file: string): Promise<FileHold> {
  if (!HOLDS_LOCK) return { release: async () => undefined };
  const child = spawn(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', HOLD_SCRIPT],
    {
      env: { ...process.env, HOLD_FILE_PATH: file },
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    },
  );
  // A PowerShell that already died must not turn `release` into an unhandled EPIPE.
  child.stdin.on('error', () => undefined);
  const exited = new Promise<void>((resolve) => child.once('close', () => resolve()));
  await heldBy(child);
  let released = false;
  return {
    async release() {
      if (released) return;
      released = true;
      child.stdin.write('\n');
      child.stdin.end();
      const timer = setTimeout(() => child.kill(), 10_000);
      await exited;
      clearTimeout(timer);
    },
  };
}

/** Resolves once `child` says it holds the file; rejects with what it said when it ends or is too slow. */
function heldBy(child: ChildProcessWithoutNullStreams): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    let output = '';
    let errors = '';
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error(`The file was not held within ${HOLD_TIMEOUT_MS} ms: ${errors}`));
    }, HOLD_TIMEOUT_MS);
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (text: string) => {
      output += text;
      if (!output.includes('held')) return;
      clearTimeout(timer);
      resolve();
    });
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (text: string) => {
      errors += text;
    });
    child.once('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.once('close', () => {
      clearTimeout(timer);
      reject(new Error(`The file could not be held: ${errors}`));
    });
  });
}
