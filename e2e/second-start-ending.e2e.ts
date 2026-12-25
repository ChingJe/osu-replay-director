// A second start that comes while the first instance is quitting (its window was closed but it
// still holds the single-instance lock) must not end with nothing on screen: the quitting
// instance says so in its log and starts the application again when it has ended. The first
// instance is held in its quitting state by a `before-quit` listener of the test, which the test
// lifts when it is ready. The application that comes up afterwards says its process id itself
// and is ended by it.
import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright';
import type { Browser } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AUDIO_SWITCHES } from '../test-support/audio-clock.ts';
import { displaySwitches } from '../test-support/e2e-display.ts';
import { appEnvironment, appLaunch, launchApp } from './launch.ts';
import { untilValue } from './timing.ts';
import type { LaunchedApp } from './launch.ts';

let launched: LaunchedApp;
let userData = '';
let logFile = '';
/** Whether the application that started again was ended by the test. */
let ended = false;

/** Sends `signal` to the process `pid` (0 only asks); false when there is no such process. */
function signalTo(pid: number, signal: NodeJS.Signals | 0): boolean {
  try {
    return process.kill(pid, signal);
  } catch {
    return false;
  }
}

/** Connects to the application that runs on the test's folders, and says which process it is. */
async function connectAgain(timeoutMs: number): Promise<{ browser: Browser; pid: number }> {
  const port = await untilValue(
    async () => {
      const text = await readFile(path.join(userData, 'DevToolsActivePort'), 'utf8').catch(
        () => '',
      );
      return Number.parseInt(text.split('\n')[0] ?? '', 10);
    },
    (value) => value > 0,
    { timeoutMs },
  );
  const browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
  const session = await browser.newBrowserCDPSession();
  const { processInfo } = await session.send('SystemInfo.getProcessInfo');
  return { browser, pid: processInfo.find(({ type }) => type === 'browser')!.id };
}

/** Ends the application and then the connection: closing that first can take 30 s. */
async function endAgain({ browser, pid }: { browser: Browser; pid: number }): Promise<void> {
  signalTo(pid, 'SIGKILL');
  await untilValue(
    async () => signalTo(pid, 0),
    (running) => !running,
  );
  ended = true;
  await browser.close().catch(() => undefined);
}

async function logLines(): Promise<string[]> {
  const text = await readFile(logFile, 'utf8').catch(() => '');
  return text.split('\n').filter((line) => line !== '');
}

/** Starts the app again on the first one's folders and resolves to its exit code. */
function startSecond(): Promise<number | null> {
  return new Promise((resolve, reject) => {
    const child = spawn(
      appLaunch.executablePath,
      [...displaySwitches(), ...AUDIO_SWITCHES, appLaunch.appDir],
      {
        cwd: appLaunch.cwd,
        env: appEnvironment(launched.tempDir, {}),
        stdio: 'ignore',
        windowsHide: true,
      },
    );
    child.once('error', reject);
    child.once('exit', (code) => resolve(code));
  });
}

const count = (lines: string[], text: string): number =>
  lines.filter((line) => line.includes(text)).length;

beforeAll(async () => {
  launched = await launchApp();
  await launched.page.waitForSelector('#beatmap-sets', { timeout: 60_000 });
  userData = path.join(launched.tempDir, 'user-data');
  const logs = await launched.app.evaluate(({ app }) => app.getPath('logs'));
  logFile = path.join(logs, 'ord.log');
}, 120_000);

afterAll(async () => {
  if (launched === undefined) return;
  // A test that failed on the way leaves the application running.
  if (!ended) await connectAgain(5_000).then(endAgain, () => undefined);
  await launched?.close();
});

describe.skipIf(process.platform === 'win32')(
  'a second start while the first one is quitting',
  () => {
    it('starts the application again with a visible window once the first has ended', async () => {
      await launched.app.evaluate(({ app, BrowserWindow }) => {
        const state = globalThis as { ordHoldQuit?: boolean };
        state.ordHoldQuit = true;
        app.on('before-quit', (event) => {
          if (state.ordHoldQuit) event.preventDefault();
        });
        BrowserWindow.getAllWindows()[0]!.close();
      });
      await untilValue(
        () => launched.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length),
        (windows) => windows === 0,
        { timeoutMs: 30_000 },
      );
      const before = await logLines();
      expect(await startSecond()).toBe(0);

      const asked = await untilValue(
        logLines,
        (lines) => lines.some((line) => line.includes('this instance is ending')),
        { timeoutMs: 20_000 },
      );
      expect(asked.some((line) => line.includes('starts again when it has ended'))).toBe(true);
      expect(count(asked, 'held by another instance')).toBe(
        count(before, 'held by another instance') + 1,
      );

      // The first instance is let go; the application then starts again.
      await launched.app
        .evaluate(({ app }) => {
          (globalThis as { ordHoldQuit?: boolean }).ordHoldQuit = false;
          app.quit();
        })
        .catch(() => undefined);
      const again = await untilValue(
        logLines,
        (lines) =>
          count(lines, 'single-instance lock taken') >= 2 &&
          count(lines, 'window created and shown') >= 2,
        { timeoutMs: 60_000 },
      );
      expect(count(again, 'single-instance lock taken')).toBe(2);

      // Its window: the page of the new instance is reachable and shown.
      const started = await connectAgain(30_000);
      try {
        const page = await untilValue(
          async () =>
            started.browser
              .contexts()
              .flatMap((context) => context.pages())
              .find((candidate) => candidate.url().startsWith('ord://')) ?? null,
          (found) => found !== null,
          { timeoutMs: 30_000 },
        );
        expect(await page!.evaluate(() => document.visibilityState)).toBe('visible');
      } finally {
        await endAgain(started);
      }
    });
  },
);
