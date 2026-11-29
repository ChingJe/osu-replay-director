// End-to-end checks that a paused playback can always be played again after
// the user has been away from the window: the audio context, which the system
// may have stopped meanwhile, is started again by play, the audio clock having
// lost time while the window was hidden does not hold the playback back, and a
// menu left open while the window was in the background gives the keyboard
// back. An audio clock that stands still while playing pauses with a warning.
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { ElectronApplication, Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeZip } from '../test-support/archives.ts';
import { answerImportDialog, launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { clickTimeline, playbackSnapshot, waitForPlayback } from './player.ts';
import { clickTrackWav, syntheticOsuFile } from './synthetic-map.ts';
import { letTimePass } from './timing.ts';

/** What the test adds to the page's window to reach and steer its audio context. */
interface AudioTestHooks {
  testAudioContext: AudioContext;
  testAudioLost: number;
  testAudioFrozenAt: number | null;
  /** The looping sound sources that started and have neither been stopped nor ended. */
  testLoopingSources: Set<AudioBufferSourceNode>;
}

/**
 * "At once": well under the 3 s that the audio clock is held back, which a playback waiting for
 * the clock to catch up would take. Not the 1.2 s of a quiet machine, so that a busy one passes.
 */
const PLAYS_AT_ONCE_MS = 2500;

/** How long the window stays hidden in the test of a window that was away. */
const HIDDEN_MS = 3500;

let launched: LaunchedApp;
let page: Page;

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
  await page.setViewportSize({ width: 1280, height: 720 });
  // Keeps the page's audio context where the test can reach it, with a
  // `currentTime` the test can hold back (`testAudioLost` seconds, as an
  // audio clock that lost time against the system clock) or freeze
  // (`testAudioFrozenAt`, as a device that stopped answering while the
  // context reads as running). The context is made when the first playback
  // starts, after this.
  await page.evaluate(() => {
    const Original = window.AudioContext;
    const reachable = window as unknown as AudioTestHooks;
    const realTime = Object.getOwnPropertyDescriptor(
      BaseAudioContext.prototype,
      'currentTime',
    )!.get!;
    reachable.testAudioLost = 0;
    reachable.testAudioFrozenAt = null;
    // Which looping sounds (the slider's slide, the spinner's spin) are sounding at the moment.
    // Once per page: a second patch would wrap the first one's wrappers.
    if (reachable.testLoopingSources !== undefined) return;
    const looping = new Set<AudioBufferSourceNode>();
    reachable.testLoopingSources = looping;
    const { start, stop } = AudioBufferSourceNode.prototype;
    AudioBufferSourceNode.prototype.start = function (...args) {
      if (this.loop) {
        looping.add(this);
        this.addEventListener('ended', () => looping.delete(this));
      }
      return start.apply(this, args);
    };
    AudioBufferSourceNode.prototype.stop = function (...args) {
      looping.delete(this);
      return stop.apply(this, args);
    };
    window.AudioContext = class extends Original {
      constructor(options?: AudioContextOptions) {
        super(options);
        reachable.testAudioContext = this;
        Object.defineProperty(this, 'currentTime', {
          get: () =>
            reachable.testAudioFrozenAt ??
            Math.max(0, (realTime.call(this) as number) - reachable.testAudioLost),
        });
      }
    };
  });
});

afterAll(async () => {
  await launched?.close();
});

/** Pauses the playback with Space, from wherever the focus is not taken. */
async function pause(): Promise<void> {
  if ((await playbackSnapshot(page))?.playing) await page.keyboard.press('Space');
  await waitForPlayback(page, (state) => !state.playing, 20_000);
}

/** The window loses the focus to another one, then gets it back. */
async function leaveWindowAndComeBack(): Promise<void> {
  await page.evaluate(() => {
    window.dispatchEvent(new Event('blur'));
    window.dispatchEvent(new Event('focus'));
  });
}

/** Hides the app's window, as minimizing it does for the page. */
async function hideWindow(app: ElectronApplication): Promise<void> {
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.hide());
}

/** Shows the app's window again, without taking the focus where the tests must not. */
async function showWindow(app: ElectronApplication): Promise<void> {
  await app.evaluate(({ BrowserWindow }) => {
    const window = BrowserWindow.getAllWindows()[0]!;
    // Windows tests keep the windows from taking the focus of the person at the machine.
    if (process.env.ORD_TEST_BACKGROUND_WINDOWS === '1') {
      window.showInactive();
    } else {
      window.show();
      window.focus();
    }
  });
}

describe('playing again after leaving the window', () => {
  it('starts an Auto playback of a synthetic beatmap', async () => {
    const archive = path.join(launched.tempDir, 'picked', 'Synthetic Artist - Synthetic Song.osz');
    await mkdir(path.dirname(archive), { recursive: true });
    await writeFile(
      archive,
      makeZip([
        {
          name: 'Synthetic Artist - Synthetic Song (Test Mapper) [Auto Test].osu',
          data: syntheticOsuFile('click.wav'),
        },
        // Long enough that the playback never reaches its end in this file.
        { name: 'click.wav', data: clickTrackWav(60_000), deflate: true },
      ]),
    );
    await answerImportDialog(launched.app, [archive]);
    await page.waitForSelector('#beatmap-sets[data-state="ready"]');
    await page.click('#import-button');
    await page.click('[data-item="import-files"]');
    await page.waitForSelector('#beatmap-sets[data-count="1"]');
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press('Enter');
    await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
    await waitForPlayback(page, (state) => state.playing);
    await pause();
  });

  it('plays with Space after the system stopped the audio context while paused', async () => {
    const paused = (await playbackSnapshot(page))!;
    const state = await page.evaluate(async () => {
      const context = (window as unknown as AudioTestHooks).testAudioContext;
      await context.suspend();
      return context.state;
    });
    expect(state).toBe('suspended');
    await page.keyboard.press('Space');
    const playing = await waitForPlayback(
      page,
      (snapshot) => snapshot.playing && snapshot.time > paused.time + 300,
      20_000,
    );
    expect(playing.status).toBe('running');
    await pause();
  });

  it('plays with Space after the speed menu was left open in the background', async () => {
    const before = (await playbackSnapshot(page))!;
    await page.click('[data-select="speed"] .select__btn');
    await page.waitForSelector('[data-select="speed"] [role="option"]', { state: 'visible' });
    await leaveWindowAndComeBack();
    await page.keyboard.press('Space');
    const playing = await waitForPlayback(page, (state) => state.playing, 20_000);
    expect(playing.speed).toBe(before.speed);
    expect(await page.isVisible('[data-select="speed"] [role="option"]')).toBe(false);
    await pause();
  });

  it('pauses a playing playback when the window is hidden, and no sound keeps looping', async () => {
    const { app } = launched;
    const start = (await playbackSnapshot(page))!;
    // Just before the spinner (the slider and the spinner both loop a sound while they are on).
    await clickTimeline(page, 4300, start.range);
    await page.keyboard.press('Space');
    await page.waitForFunction(
      () => (window as unknown as AudioTestHooks).testLoopingSources.size > 0,
      undefined,
      { timeout: 20_000, polling: 'raf' },
    );
    expect((await playbackSnapshot(page))!.playing).toBe(true);
    await hideWindow(app);
    // The test runs keep the page "visible" whatever happens to the window (a virtual X display has
    // no window manager, and Windows test runs keep their windows from being treated as covered
    // or minimized), so the page is told what a hidden window tells it.
    await page.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await waitForPlayback(page, (state) => !state.playing, 20_000);
    expect(
      await page.evaluate(() => (window as unknown as AudioTestHooks).testLoopingSources.size),
    ).toBe(0);
    await showWindow(app);
    await page.evaluate(() => {
      delete (document as { visibilityState?: unknown }).visibilityState;
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await page.waitForFunction(() => document.visibilityState === 'visible');
    // Still paused where it was left: the playback waits for the person.
    expect((await playbackSnapshot(page))!.playing).toBe(false);
  });

  it('plays at once with Space after the window was hidden and the audio clock lost time', async () => {
    const { app } = launched;
    await hideWindow(app);
    // The audio clock cannot lose more time than passed, so the window stays hidden longer than
    // the 3 s that the clock is held back below.
    await letTimePass(HIDDEN_MS);
    // Meanwhile the audio clock fell 3 s behind the system clock (a device
    // that slept, an audio thread that was throttled).
    await page.evaluate(() => {
      (window as unknown as AudioTestHooks).testAudioLost += 3;
    });
    await showWindow(app);
    await page.waitForFunction(() => document.visibilityState === 'visible');
    const paused = (await playbackSnapshot(page))!;
    expect(paused.playing).toBe(false);
    await page.keyboard.press('Space');
    await waitForPlayback(
      page,
      (snapshot) => snapshot.playing && snapshot.time > paused.time + 300,
      PLAYS_AT_ONCE_MS,
    );
    await pause();
  });

  it('pauses with a warning when the audio clock stands still while playing', async () => {
    const before = (await playbackSnapshot(page))!;
    await page.keyboard.press('Space');
    await waitForPlayback(page, (state) => state.playing && state.time > before.time + 100, 20_000);
    await page.evaluate(() => {
      const hooks = window as unknown as AudioTestHooks;
      hooks.testAudioFrozenAt = hooks.testAudioContext.currentTime;
    });
    await page.waitForFunction(
      () =>
        [...document.querySelectorAll('.toast .msg')].some(
          (message) =>
            message.textContent === 'The audio device is not responding. Press play to try again.',
        ),
      undefined,
      { timeout: 20_000 },
    );
    await waitForPlayback(page, (state) => !state.playing, 20_000);
    expect(
      await page.evaluate(() => (window as unknown as AudioTestHooks).testAudioContext.state),
    ).toBe('running');
    await page.evaluate(() => {
      (window as unknown as AudioTestHooks).testAudioFrozenAt = null;
    });
  });

  it('logged no console errors', () => {
    expect(launched.consoleErrors).toEqual([]);
  });
});
