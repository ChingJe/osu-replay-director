// End-to-end check that only one instance of the app runs per user-data folder: a second process
// started on the same folders ends by itself (and opens no window), while the first one goes on
// and brings its window forward, restoring it when it was minimized. Two instances would share
// and overwrite each other's library state. The second process is the app's own executable with
// the same environment as the first.
import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AUDIO_SWITCHES } from '../test-support/audio-clock.ts';
import { displaySwitches } from '../test-support/e2e-display.ts';
import { appEnvironment, appLaunch, launchApp } from './launch.ts';
import { untilValue } from './timing.ts';
import type { LaunchedApp } from './launch.ts';

/** How long a second instance may take to end by itself, ms (it only has to ask the first). */
const ENDS_WITHIN_MS = 60_000;

let launched: LaunchedApp;

/** Starts the app again on the first one's folders, and resolves to how it ended. */
function startSecond(extraArgs: string[] = []): Promise<{ code: number | null; output: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(
      appLaunch.executablePath,
      [...displaySwitches(), ...AUDIO_SWITCHES, ...extraArgs, appLaunch.appDir],
      {
        cwd: appLaunch.cwd,
        env: appEnvironment(launched.tempDir, {}),
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
      },
    );
    let output = '';
    for (const stream of [child.stdout, child.stderr]) {
      stream.setEncoding('utf8');
      stream.on('data', (text: string) => {
        output += text;
      });
    }
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error(`The second instance was still running after ${ENDS_WITHIN_MS} ms`));
    }, ENDS_WITHIN_MS);
    child.once('error', reject);
    child.once('exit', (code) => {
      clearTimeout(timer);
      resolve({ code, output });
    });
  });
}

/** The lines of the application's log so far. */
async function logLines(): Promise<string[]> {
  const folder = await launched.app.evaluate(({ app }) => app.getPath('logs'));
  const text = await readFile(path.join(folder, 'ord.log'), 'utf8').catch(() => '');
  return text.split('\n').filter((line) => line !== '');
}

/** The milliseconds a "Startup" line of the log says, and its text. */
function startupStep(line: string): { ms: number; step: string } | null {
  const found = /Startup \+(\d+) ms: (.*)$/.exec(line);
  return found === null ? null : { ms: Number(found[1]), step: found[2]! };
}

/** What the first instance's windows are like. */
function windowState(): Promise<{ count: number; minimized: boolean; visible: boolean }> {
  return launched.app.evaluate(({ BrowserWindow }) => {
    const windows = BrowserWindow.getAllWindows();
    const [first] = windows;
    return {
      count: windows.length,
      minimized: first?.isMinimized() ?? false,
      visible: first?.isVisible() ?? false,
    };
  });
}

beforeAll(async () => {
  launched = await launchApp();
  await launched.page.waitForSelector('#beatmap-sets', { timeout: 60_000 });
}, 120_000);

afterAll(async () => {
  await launched?.close();
});

describe('a second instance', () => {
  it('finds the steps of the first start in the log, in order, with no unhandled rejection', async () => {
    const started = await untilValue(
      logLines,
      (lines) => lines.some((line) => line.includes('Startup') && line.includes('page loaded')),
      { timeoutMs: 30_000 },
    );
    const steps = started.flatMap((line) => startupStep(line) ?? []);
    const order = [
      'main script running',
      'single-instance lock taken',
      'ready',
      'window created and shown',
    ].map((step) => steps.findIndex((entry) => entry.step === step));
    expect(order.every((at) => at >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(steps.some((entry) => entry.step.startsWith('page loaded'))).toBe(true);
    const times = steps.map((entry) => entry.ms);
    expect([...times].sort((a, b) => a - b)).toEqual(times);
    // A load of the page that was refused is a line of its own, never an unhandled rejection.
    expect(started.filter((line) => line.includes('Unhandled promise rejection'))).toEqual([]);
  });

  it('ends by itself and leaves the first one running with its one window', async () => {
    const before = await windowState();
    expect(before.count).toBe(1);
    const second = await startSecond();
    expect(second.code).toBe(0);
    expect(await windowState()).toMatchObject({ count: 1, visible: true });
    // The first one still answers.
    const info = await launched.page.evaluate(() => window.ord!.invoke('app.info', {}));
    expect(info.ok).toBe(true);
    // One line in the log says why it ended.
    const held = (await logLines()).filter((line) => line.includes('held by another instance'));
    expect(held).toHaveLength(1);
  });

  it('does not end when it has folders of its own: only the same folders count', async () => {
    const other = await launchApp();
    try {
      await other.page.waitForSelector('#beatmap-sets', { timeout: 60_000 });
      expect(other.app.windows().length).toBe(1);
      expect(await windowState()).toMatchObject({ count: 1 });
    } finally {
      await other.close();
    }
  });

  it('shows a hidden first window, and both processes write a line saying what happened', async () => {
    await launched.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.hide());
    expect(await windowState()).toMatchObject({ visible: false, minimized: false });
    const heldBefore = (await logLines()).filter((line) =>
      line.includes('held by another instance'),
    ).length;
    const second = await startSecond();
    expect(second.code).toBe(0);
    const shown = await untilValue(windowState, (state) => state.visible, { timeoutMs: 10_000 });
    expect(shown).toMatchObject({ count: 1, visible: true, minimized: false });
    const lines = await untilValue(
      logLines,
      (all) => all.some((line) => line.includes('Second instance started: the window was')),
      { timeoutMs: 10_000 },
    );
    expect(lines.filter((line) => line.includes('held by another instance'))).toHaveLength(
      heldBefore + 1,
    );
    expect(lines.some((line) => /Second instance started: the window was shown/.test(line))).toBe(
      true,
    );
  });

  // On a desktop the tests run with windows kept out of the way and never focused (the switch
  // that also keeps the app from raising its window), so only the virtual display shows it. It
  // has no window manager that could minimize a window, so the window says it is minimized and
  // the calls that bring it forward are noted instead of reaching the system.
  it.skipIf(process.platform === 'win32')('restores and focuses the first window', async () => {
    await launched.app.evaluate(({ BrowserWindow }) => {
      const window = BrowserWindow.getAllWindows()[0]!;
      const calls: string[] = [];
      (globalThis as { ordWindowCalls?: string[] }).ordWindowCalls = calls;
      window.isMinimized = () => true;
      window.restore = () => void calls.push('restore');
      window.focus = () => void calls.push('focus');
    });
    const second = await startSecond();
    expect(second.code).toBe(0);
    const calls = await untilValue(
      () =>
        launched.app.evaluate(
          () => (globalThis as { ordWindowCalls?: string[] }).ordWindowCalls ?? [],
        ),
      (noted) => noted.length >= 2,
      { timeoutMs: 10_000, intervalMs: 100 },
    );
    expect(calls).toEqual(['restore', 'focus']);
  });

  it('logged no console errors', () => {
    expect(launched.consoleErrors).toEqual([]);
  });
});
