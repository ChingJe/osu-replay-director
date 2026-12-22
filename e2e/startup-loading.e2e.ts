// The app shows its window at once, with a loading page, while the services (the library and the
// rest) are still being built: what the page asks of them waits, the loading page names the step
// only after half a second, and it goes away when the library has drawn. The test holds the
// services back (`ORD_TEST_HOLD_SERVICES`) to look at the window while they are not there yet.
import { mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { _electron as electron } from 'playwright';
import { afterEach, describe, expect, it } from 'vitest';
import type { ElectronApplication, Page } from 'playwright';
import { AUDIO_SWITCHES } from '../test-support/audio-clock.ts';
import { closeOrKill } from './close-app.ts';
import { displaySwitches } from '../test-support/e2e-display.ts';
import { settlesWithin } from '../test-support/timing.ts';
import {
  INTERFACE_TIMEOUT_MS,
  appEnvironment,
  appLaunch,
  launchDrawing,
  loadingPageHasLeft,
} from './launch.ts';
import { hexOf, tokenColour } from './colours.ts';
import { answerLinkQuestion, holdLinkQuestion, linkQuestion } from './link-question.ts';
import { untilValue } from './timing.ts';

interface Held {
  app: ElectronApplication;
  page: Page;
  tempDir: string;
  /** The file the main process keeps the window's colour in. */
  colorFile: string;
}

const opened: Held[] = [];

/** Starts the app with its services held back, on the folders of `tempDir`. */
async function launchHeld(tempDir: string, extraEnv: Record<string, string> = {}): Promise<Held> {
  const env = appEnvironment(tempDir, { ORD_TEST_HOLD_SERVICES: '1', ...extraEnv });
  const { app, page } = await launchDrawing(() =>
    electron.launch({
      executablePath: appLaunch.executablePath,
      args: [...displaySwitches(), ...AUDIO_SWITCHES, appLaunch.appDir],
      env,
      cwd: appLaunch.cwd,
    }),
  );
  const held = {
    app,
    page,
    tempDir,
    colorFile: path.join(tempDir, 'user-data', 'boot-background.json'),
  };
  opened.push(held);
  return held;
}

/** Lets the held services start. */
function release(app: ElectronApplication): Promise<void> {
  return app.evaluate(() => {
    (globalThis as { ordTestReleaseServices?: () => void }).ordTestReleaseServices?.();
  });
}

async function newTempDir(): Promise<string> {
  return mkdtemp(path.join(os.tmpdir(), 'ord-e2e-startup-'));
}

afterEach(async () => {
  for (const held of opened.splice(0)) {
    await release(held.app).catch(() => {});
    await closeOrKill(held.app);
    await rm(held.tempDir, { recursive: true, force: true });
  }
});

/** The colour of the loading page's background, as the page computes it. */
function loadingBackground(page: Page): Promise<string> {
  return page.evaluate(() => {
    const boot = document.getElementById('boot');
    return boot === null ? '' : getComputedStyle(boot).backgroundColor;
  });
}

describe('start-up', () => {
  it('shows the window with the loading page before the services exist, and names the step only after half a second', async () => {
    const { app, page } = await launchHeld(await newTempDir());

    // The window is there and shown, and the page is the loading page, not the library.
    const windows = await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows().map((window) => window.isVisible()),
    );
    expect(windows).toEqual([true]);
    const boot = await page.evaluate(() => {
      const element = document.getElementById('boot');
      return {
        role: element?.getAttribute('role') ?? null,
        live: element?.getAttribute('aria-live') ?? null,
        hasLibrary: document.querySelector('#beatmap-sets') !== null,
      };
    });
    expect(boot).toEqual({ role: 'status', live: 'polite', hasLibrary: false });
    // Without a colour kept yet, the default one (the page's inline style, allowed by its policy).
    expect(await loadingBackground(page)).toBe('rgb(21, 21, 28)');

    // The line is clear for the first 500 ms and shown from then on: the page's own animation,
    // looked at at two moments of its timeline instead of waiting for them.
    const opacities = await page.evaluate(() => {
      const step = document.getElementById('boot-step')!;
      const animation = document
        .getAnimations()
        .find((candidate) => (candidate as CSSAnimation).animationName === 'boot-step-show')!;
      const at = (time: number): string => {
        animation.pause();
        animation.currentTime = time;
        return getComputedStyle(step).opacity;
      };
      const result = {
        delay: animation.effect!.getTiming().delay,
        early: at(100),
        justBefore: at(499),
        shown: at(500),
        later: at(5000),
      };
      animation.finish();
      return result;
    });
    expect(opacities).toEqual({ delay: 500, early: '0', justBefore: '0', shown: '1', later: '1' });

    // The script has run meanwhile and waits for the services: that is the line it says.
    await untilValue(
      () => page.evaluate(() => document.getElementById('boot-step')?.textContent ?? ''),
      (text) => text === 'Opening the library…',
    );
  }, 120_000);

  it('holds what the page asks of the services until they are ready, then answers it', async () => {
    const { app, page } = await launchHeld(await newTempDir());
    await page.evaluate(() => {
      const state = globalThis as unknown as { asked?: Promise<unknown>; answer?: unknown };
      state.asked = window.ord!.invoke('app.info', {}).then((answer) => {
        state.answer = answer;
      });
    });
    expect(await page.evaluate(() => (globalThis as { answer?: unknown }).answer)).toBeUndefined();
    await release(app);
    const answer = await untilValue(
      () => page.evaluate(() => (globalThis as { answer?: unknown }).answer),
      (value) => value !== undefined,
    );
    expect(answer).toMatchObject({ ok: true, value: { platform: process.platform } });
  }, 120_000);

  it('takes the loading page away once the library has drawn, and keeps the theme’s colour for the next start', async () => {
    const tempDir = await newTempDir();
    const first = await launchHeld(tempDir);
    await release(first.app);
    await first.page.waitForFunction(loadingPageHasLeft, undefined, {
      timeout: INTERFACE_TIMEOUT_MS,
    });
    // It leaves after the library has drawn, never before.
    expect(await first.page.evaluate(() => document.querySelector('#beatmap-sets') !== null)).toBe(
      true,
    );
    await first.page.waitForFunction(() => document.getElementById('boot') === null);

    // The colour the theme gives the page is what the main process keeps and gives the window.
    const themeColor = hexOf(await tokenColour(first.page, '--color-bg'));
    expect(themeColor).toMatch(/^#[0-9a-f]{6}$/);
    const kept = await untilValue(
      () => readFile(first.colorFile, 'utf8').catch(() => ''),
      (text) => text !== '',
    );
    expect(JSON.parse(kept)).toEqual({ color: themeColor });
    const windowColor = await first.app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0]!.getBackgroundColor(),
    );
    expect(windowColor.toLowerCase()).toMatch(new RegExp(`^#(ff)?${themeColor.slice(1)}$`));
    await closeOrKill(first.app);
    opened.splice(opened.indexOf(first), 1);

    // The next start's loading page and window have it from the first frame on.
    const second = await launchHeld(tempDir);
    const [red, green, blue] = [1, 3, 5].map((at) => parseInt(themeColor.slice(at, at + 2), 16));
    expect(await loadingBackground(second.page)).toBe(`rgb(${red}, ${green}, ${blue})`);
    const secondWindow = await second.app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0]!.getBackgroundColor(),
    );
    expect(secondWindow.toLowerCase()).toMatch(new RegExp(`^#(ff)?${themeColor.slice(1)}$`));
  }, 180_000);

  it('uses the default colour when the kept one cannot be read', async () => {
    const tempDir = await newTempDir();
    await mkdir(path.join(tempDir, 'user-data'), { recursive: true });
    await writeFile(path.join(tempDir, 'user-data', 'boot-background.json'), '{ not json');
    const { page } = await launchHeld(tempDir);
    expect(await loadingBackground(page)).toBe('rgb(21, 21, 28)');
  }, 120_000);

  it('does not quit when the window is closed before the services exist, until they do', async () => {
    const { app } = await launchHeld(await newTempDir());
    const proc = app.process();
    const exited = new Promise<void>((resolve) => proc.once('exit', () => resolve()));
    await app.evaluate(({ BrowserWindow }) => {
      for (const window of BrowserWindow.getAllWindows()) window.close();
    });
    // Nothing may end the app while its services are half built: a stretch of time with it still running.
    expect(await settlesWithin(exited, 2000)).toBe(false);
    await release(app);
    expect(await settlesWithin(exited, 30_000)).toBe(true);
  }, 120_000);

  it('quits within a bound when the window is closed and the services never come', async () => {
    const { app } = await launchHeld(await newTempDir(), { ORD_TEST_QUIT_WAIT_MS: '2000' });
    const exited = new Promise<void>((resolve) => app.process().once('exit', () => resolve()));
    await app.evaluate(({ BrowserWindow }) => {
      for (const window of BrowserWindow.getAllWindows()) window.close();
    });
    // An invisible process that held the single-instance lock for good would fail this.
    expect(await settlesWithin(exited, 40_000)).toBe(true);
  }, 120_000);

  it('ends a start that is stuck as a failed start: logged, and the app exits with 1', async () => {
    const tempDir = await newTempDir();
    const { app, page } = await launchHeld(tempDir, { ORD_TEST_STARTUP_LIMIT_MS: '3000' });
    const proc = app.process();
    const exit = new Promise<number | null>((resolve) =>
      proc.once('exit', (code) => resolve(code)),
    );
    // Until the limit the page just waits (the loading page stays; no settings error appears).
    expect(await page.evaluate(() => document.getElementById('boot') !== null)).toBe(true);
    expect(await settlesWithin(exit, 30_000)).toBe(true);
    expect(await exit).toBe(1);
    const logged = await findInFiles(tempDir, 'Failed to start');
    expect(logged).toBe(true);
  }, 120_000);

  /** The app held back, with a link to another place in the library `folder` of its data. */
  async function launchLinked(folder: string): Promise<Held & { disk: string }> {
    const tempDir = await newTempDir();
    const disk = path.join(tempDir, 'disk');
    const library = path.join(tempDir, folder);
    await mkdir(disk);
    await mkdir(library, { recursive: true });
    await mkdir(path.join(tempDir, 'user-data'), { recursive: true });
    await symlink(disk, path.join(library, 'songs'), 'junction');
    await writeFile(
      path.join(tempDir, 'user-data', 'app-settings.json'),
      JSON.stringify({ version: 1, libraryDir: library }),
    );
    const data = path.join(tempDir, 'xdg');
    // An empty ORD_DATA_DIR does not fix the folder, so that the setting counts.
    const env = { ORD_DATA_DIR: '', XDG_DATA_HOME: data, LOCALAPPDATA: data };
    const held = await launchHeld(tempDir, env);
    await holdLinkQuestion(held.app);
    await release(held.app);
    return { ...held, disk };
  }

  it('asks about a link of the library first, and opens the default library after a no', async () => {
    const { app, page, disk } = await launchLinked('mine');
    const question = await linkQuestion(app);
    expect(question.buttons).toEqual(['Yes, open the library', 'No, open the default library']);
    expect(await readdir(disk)).toEqual([]);
    await answerLinkQuestion(app, 1);
    await page.waitForSelector('[data-library-problem="unconfirmed"]');
    expect(await readdir(disk)).toEqual([]);
  }, 120_000);

  it('quits without an error after a no about the default library', async () => {
    const { app, tempDir, disk } = await launchLinked('xdg/osu-replay-director/library');
    const exit = new Promise<number | null>((resolve) => app.process().once('exit', resolve));
    expect((await linkQuestion(app)).buttons![1]).toBe('No, quit');
    await answerLinkQuestion(app, 1).catch(() => {});
    expect(await settlesWithin(exit, 30_000)).toBe(true);
    expect(await exit).toBe(0);
    expect(await readdir(disk)).toEqual([]);
    expect(await findInFiles(path.join(tempDir, 'user-data'), 'Failed to start')).toBe(false);
  }, 120_000);
});

/** Whether a file under `folder` holds `text`. */
async function findInFiles(folder: string, text: string): Promise<boolean> {
  for (const entry of await readdir(folder, { withFileTypes: true })) {
    const file = path.join(folder, entry.name);
    if (entry.isDirectory()) {
      if (await findInFiles(file, text)) return true;
    } else if ((await readFile(file, 'utf8').catch(() => '')).includes(text)) return true;
  }
  return false;
}
