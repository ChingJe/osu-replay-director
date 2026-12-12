/**
 * `captureNpm` (`scripts/lib.mjs`): when npm is stopped for taking too long, the result still
 * comes in a bounded time, even if a program that npm started keeps the output open.
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

const { captureNpm } = (await import(new URL('../lib.mjs', import.meta.url).href)) as {
  captureNpm: (
    args: string[],
    options?: { timeoutMs?: number; graceMs?: number },
  ) => Promise<{ stdout: string; timedOut: boolean }>;
};

const folders: string[] = [];
const execpath = process.env.npm_execpath;
afterEach(() => {
  if (execpath === undefined) delete process.env.npm_execpath;
  else process.env.npm_execpath = execpath;
  for (const folder of folders.splice(0)) {
    // End the stray program by its own pid, so nothing runs on after the suite.
    try {
      process.kill(Number(readFileSync(path.join(folder, 'stray.pid'), 'utf8')), 'SIGKILL');
    } catch {
      // It is gone already, or never started.
    }
    rmSync(folder, { recursive: true, force: true });
  }
});

/** How long the stray program lives: it ends by itself, after the test has long been done. */
const STRAY_LIVES_MS = 20_000;

describe('captureNpm', () => {
  it('settles in a bounded time when a program npm started holds the output open', async () => {
    const folder = mkdtempSync(path.join(os.tmpdir(), 'capture-npm-'));
    folders.push(folder);
    const fakeNpm = path.join(folder, 'fake-npm.js');
    // The fake npm prints something, then starts a program that ignores the signal and holds
    // the output pipe open, and waits.
    writeFileSync(
      fakeNpm,
      `const { spawn } = require('node:child_process');
process.stdout.write('partial\\n');
const stray = spawn(process.execPath, ['-e', 'process.on("SIGTERM", () => {}); setTimeout(() => {}, ${STRAY_LIVES_MS})'], { stdio: ['ignore', 'inherit', 'inherit'] });
require('node:fs').writeFileSync(${JSON.stringify(path.join(folder, 'stray.pid'))}, String(stray.pid));
setTimeout(() => {}, ${STRAY_LIVES_MS});
`,
    );
    process.env.npm_execpath = fakeNpm;
    const began = Date.now();
    const result = await captureNpm(['audit'], { timeoutMs: 4000, graceMs: 300 });
    expect(result.timedOut).toBe(true);
    expect(result.stdout).toBe('partial\n');
    // Without the fix the result waits for the stray program to end by itself.
    expect(Date.now() - began).toBeLessThan(12_000);
  }, 30_000);

  it('returns what npm printed when it ends in time', async () => {
    const folder = mkdtempSync(path.join(os.tmpdir(), 'capture-npm-'));
    folders.push(folder);
    const fakeNpm = path.join(folder, 'fake-npm.js');
    writeFileSync(fakeNpm, "process.stdout.write('done\\n');\n");
    process.env.npm_execpath = fakeNpm;
    const result = await captureNpm(['audit'], { timeoutMs: 5000 });
    expect(result).toEqual({ stdout: 'done\n', timedOut: false });
  });
});
