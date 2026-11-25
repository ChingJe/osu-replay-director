// End-to-end check that only one instance of the app runs per user-data folder: a second process
// started on the same folders ends by itself (and opens no window), while the first one goes on
// and brings its window forward, restoring it when it was minimized. Two instances would share
// and overwrite each other's library state. The second process is the app's own executable with
// the same environment as the first.
import { spawn } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AUDIO_SWITCHES } from '../test-support/audio-clock.ts';
import { displaySwitches } from '../test-support/e2e-display.ts';
import { appEnvironment, appLaunch, launchApp, until } from './launch.ts';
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
  it('ends by itself and leaves the first one running with its one window', async () => {
    const before = await windowState();
    expect(before.count).toBe(1);
    const second = await startSecond();
    expect(second.code).toBe(0);
    expect(await windowState()).toMatchObject({ count: 1, visible: true });
    // The first one still answers.
    const info = await launched.page.evaluate(() => window.ord!.invoke('app.info', {}));
    expect(info.ok).toBe(true);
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

  // On a desktop the tests run with windows kept out of the way and never focused (the switch
  // that also keeps the app from raising its window), so only the virtual display shows the
  // window coming forward.
  it.skipIf(process.platform === 'win32')(
    'brings the first window forward, restoring it when it was minimized',
    async () => {
      await launched.app.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows()[0]!.minimize(),
      );
      await until(windowState, (state) => state.minimized, { timeoutMs: 10_000, intervalMs: 100 });
      const second = await startSecond();
      expect(second.code).toBe(0);
      await until(windowState, (state) => !state.minimized, { timeoutMs: 10_000, intervalMs: 100 });
    },
  );

  it('logged no console errors', () => {
    expect(launched.consoleErrors).toEqual([]);
  });
});
