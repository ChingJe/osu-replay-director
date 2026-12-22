// End-to-end checks of the Mode setting (Dark, Light, System): the choice changes the page at once
// and is kept over a restart, System follows the computer's setting while the app is open, a
// light app draws its loading page light from the first frame, the canvases the interface draws
// itself (a waveform, the page background) follow the mode, and a frame of the preview and the
// same frame of an export are the same bits in both modes (nothing in a video depends on it).
import { readFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { mkdtemp, rm } from 'node:fs/promises';
import { _electron as electron } from 'playwright';
import type { ElectronApplication, Page } from 'playwright';
import { afterEach, describe, expect, it } from 'vitest';
import { AUDIO_SWITCHES } from '../test-support/audio-clock.ts';
import { displaySwitches } from '../test-support/e2e-display.ts';
import { closeOrKill } from './close-app.ts';
import { hexOf, tokenColour } from './colours.ts';
import {
  INTERFACE_TIMEOUT_MS,
  appEnvironment,
  appLaunch,
  launchApp,
  launchDrawing,
} from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { loadingPageHasLeft } from './launch.ts';
import {
  comparePreviewWithExport,
  tightRange,
  onFrameGrid,
  playStart,
  previewPixels,
  waitForPreview,
} from './preview-rig.ts';
import { launchWithLongMap, openStudioWith } from './preview-setup.ts';
import { savedProject } from './saved.ts';
import { untilValue } from './timing.ts';

type Mode = 'dark' | 'light' | 'system';

/** Opens the settings from the library or the playback screen, on the Appearance category. */
async function openAppearance(page: Page): Promise<void> {
  const button = (await page.isVisible('.playback'))
    ? '#player-settings-button'
    : '#settings-button';
  await page.click(button);
  await page.click('[data-category="appearance"]');
  await page.waitForSelector('[data-segmented="mode"]');
}

/** Chooses `mode` in the settings and closes them. */
async function chooseMode(page: Page, mode: Mode): Promise<void> {
  await openAppearance(page);
  await page.click(`[data-segmented="mode"] [data-value="${mode}"]`);
}

async function closeSettings(page: Page): Promise<void> {
  await page.click('[data-settings="close"]');
  await page.waitForSelector('.settings', { state: 'detached' });
}

/** The mode the root shows (`data-mode`) and its colour scheme. */
function shown(page: Page): Promise<{ mode: string | null; scheme: string }> {
  return page.evaluate(() => ({
    mode: document.documentElement.getAttribute('data-mode'),
    scheme: getComputedStyle(document.documentElement).colorScheme,
  }));
}

/** The waveform of the game audio clip, once drawn. */
const WAVE = '.tl-clip--game canvas.tl-wave[data-wave="ready"]';

describe('the Mode setting', () => {
  let launched: LaunchedApp | null = null;

  afterEach(async () => {
    await launched?.close();
    launched = null;
  });

  it('changes the page at once and is kept over a restart', async () => {
    launched = await launchApp();
    let { page } = launched;
    await page.waitForSelector('#beatmap-sets[data-state="ready"]');
    // The default is Dark.
    expect(await shown(page)).toEqual({ mode: 'dark', scheme: 'dark' });
    const darkGround = hexOf(await tokenColour(page, '--color-bg'));

    await chooseMode(page, 'light');
    expect(await shown(page)).toEqual({ mode: 'light', scheme: 'light' });
    const lightGround = hexOf(await tokenColour(page, '--color-bg'));
    expect(lightGround).not.toBe(darkGround);
    // The settings are still open and show the choice.
    expect(
      await page.getAttribute('[data-segmented="mode"] [data-value="light"]', 'aria-checked'),
    ).toBe('true');
    expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe(
      await tokenColour(page, '--color-bg'),
    );
    await closeSettings(page);

    launched = await launched.restart();
    page = launched.page;
    await page.waitForSelector('#beatmap-sets[data-state="ready"]');
    expect(await shown(page)).toEqual({ mode: 'light', scheme: 'light' });
    expect(hexOf(await tokenColour(page, '--color-bg'))).toBe(lightGround);

    // Back to Dark: the same at once.
    await chooseMode(page, 'dark');
    expect(await shown(page)).toEqual({ mode: 'dark', scheme: 'dark' });
    expect(hexOf(await tokenColour(page, '--color-bg'))).toBe(darkGround);
  }, 180_000);

  it('follows the computer’s setting with System, while the app is open', async () => {
    launched = await launchApp();
    const { page } = launched;
    await page.waitForSelector('#beatmap-sets[data-state="ready"]');
    await page.emulateMedia({ colorScheme: 'light' });
    await chooseMode(page, 'system');
    expect((await shown(page)).mode).toBe('light');
    await page.emulateMedia({ colorScheme: 'dark' });
    await untilValue(
      () => shown(page),
      (state) => state.mode === 'dark',
    );
    await page.emulateMedia({ colorScheme: 'light' });
    await untilValue(
      () => shown(page),
      (state) => state.mode === 'light',
    );
    // An explicit choice ignores the computer: Dark stays dark under a light computer.
    await page.click('[data-segmented="mode"] [data-value="dark"]');
    expect((await shown(page)).mode).toBe('dark');
  }, 180_000);
});

describe('the loading page', () => {
  const opened: { app: ElectronApplication; tempDir: string }[] = [];

  afterEach(async () => {
    for (const held of opened.splice(0)) {
      await release(held.app).catch(() => {});
      await closeOrKill(held.app);
      await rm(held.tempDir, { recursive: true, force: true });
    }
  });

  /** Starts the app on `tempDir` with its services held back, so that the loading page stays. */
  async function launchHeld(
    tempDir: string,
    extraEnv: Record<string, string> = {},
  ): Promise<{ app: ElectronApplication; page: Page }> {
    const env = appEnvironment(tempDir, { ORD_TEST_HOLD_SERVICES: '1', ...extraEnv });
    const { app, page } = await launchDrawing(() =>
      electron.launch({
        executablePath: appLaunch.executablePath,
        args: [...displaySwitches(), ...AUDIO_SWITCHES, appLaunch.appDir],
        env,
        cwd: appLaunch.cwd,
      }),
    );
    opened.push({ app, tempDir });
    return { app, page };
  }

  function release(app: ElectronApplication): Promise<void> {
    return app.evaluate(() => {
      (globalThis as { ordTestReleaseServices?: () => void }).ordTestReleaseServices?.();
    });
  }

  it('has its ground and text light from the first frame, as the last run left them', async () => {
    const tempDir = await mkdtemp(path.join(os.tmpdir(), 'ord-e2e-light-'));
    const colourFile = path.join(tempDir, 'user-data', 'boot-background.json');
    const first = await launchHeld(tempDir);
    // The default loading page: dark ground, and its own text colour.
    const dark = await first.page.evaluate(() => ({
      ground: getComputedStyle(document.getElementById('boot')!).backgroundColor,
      text: getComputedStyle(document.getElementById('boot-step')!).color,
    }));
    await release(first.app);
    await first.page.waitForFunction(loadingPageHasLeft, undefined, {
      timeout: INTERFACE_TIMEOUT_MS,
    });
    await first.page.waitForSelector('#beatmap-sets[data-state="ready"]');
    await chooseMode(first.page, 'light');
    const ground = hexOf(await tokenColour(first.page, '--color-bg'));
    const text = hexOf(await tokenColour(first.page, '--color-text-3'));
    const kept = await untilValue(
      () => readFile(colourFile, 'utf8').catch(() => ''),
      (content) => content.includes(ground),
    );
    expect(JSON.parse(kept)).toEqual({ color: ground, text });
    await closeOrKill(first.app);
    opened.splice(0);

    const second = await launchHeld(tempDir);
    const light = await second.page.evaluate(() => ({
      ground: getComputedStyle(document.getElementById('boot')!).backgroundColor,
      text: getComputedStyle(document.getElementById('boot-step')!).color,
    }));
    const rgb = (hex: string): string =>
      `rgb(${[1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16)).join(', ')})`;
    expect(light).toEqual({ ground: rgb(ground), text: rgb(text) });
    expect(light).not.toEqual(dark);
  }, 240_000);

  /** `rgb(r, g, b)` of `#rrggbb`. */
  const rgb = (hex: string): string =>
    `rgb(${[1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16)).join(', ')})`;

  /** What the loading page and the window show now. */
  async function firstFrame(held: { app: ElectronApplication; page: Page }) {
    const page = await held.page.evaluate(() => ({
      ground: getComputedStyle(document.getElementById('boot')!).backgroundColor,
      text: getComputedStyle(document.getElementById('boot-step')!).color,
    }));
    const window = await held.app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0]!.getBackgroundColor().toLowerCase(),
    );
    return { ...page, window: window.slice(-6) };
  }

  /** Runs the app once on `tempDir`, lets `choose` set the appearance, and leaves once the colours are kept. */
  async function runAndChoose(
    tempDir: string,
    env: Record<string, string>,
    choose: (page: Page) => Promise<void>,
    kept: (content: string) => boolean,
  ): Promise<string> {
    const run = await launchHeld(tempDir, env);
    await release(run.app);
    await run.page.waitForFunction(loadingPageHasLeft, undefined, {
      timeout: INTERFACE_TIMEOUT_MS,
    });
    await run.page.waitForSelector('#beatmap-sets[data-state="ready"]');
    await choose(run.page);
    const content = await untilValue(
      () =>
        readFile(path.join(tempDir, 'user-data', 'boot-background.json'), 'utf8').catch(() => ''),
      kept,
    );
    await closeOrKill(run.app);
    opened.splice(
      opened.findIndex((held) => held.app === run.app),
      1,
    );
    return content;
  }

  it('under System starts in the look of the system setting at that time, not the one the last run had', async () => {
    const tempDir = await mkdtemp(path.join(os.tmpdir(), 'ord-e2e-system-'));
    // The last run: a light system, the System mode, so the page was light.
    const content = await runAndChoose(
      tempDir,
      { ORD_TEST_SYSTEM_THEME: 'light' },
      (page) => chooseMode(page, 'system'),
      (text) => text.includes('"system"'),
    );
    const file = JSON.parse(content) as {
      color: string;
      text?: string;
      system: { dark: { color: string; text?: string }; light: { color: string; text?: string } };
    };
    // What an older version reads, the top of the file, is the look shown last and valid.
    expect(file.color).toBe(file.system.light.color);
    expect(file.color).toMatch(/^#[0-9a-f]{6}$/);
    // A dark look never has a text colour of its own.
    expect(file.system.dark.text).toBeUndefined();
    expect(file.system.light.text).toMatch(/^#[0-9a-f]{6}$/);
    expect(file.system.dark.color).not.toBe(file.system.light.color);

    // The system turned dark while the app was closed: the dark look, from the first frame.
    const dark = await launchHeld(tempDir, { ORD_TEST_SYSTEM_THEME: 'dark' });
    expect(await firstFrame(dark)).toEqual({
      ground: rgb(file.system.dark.color),
      text: 'rgb(147, 147, 157)',
      window: file.system.dark.color.slice(1),
    });
    // The app waits for its services before it ends: held ones would keep it open until it is killed.
    await release(dark.app);
    await closeOrKill(dark.app);
    opened.splice(0);
    // And light again.
    const light = await launchHeld(tempDir, { ORD_TEST_SYSTEM_THEME: 'light' });
    expect(await firstFrame(light)).toEqual({
      ground: rgb(file.system.light.color),
      text: rgb(file.system.light.text!),
      window: file.system.light.color.slice(1),
    });
  }, 300_000);

  it('keeps the loading page’s own text on a dark page, in every theme', async () => {
    const tempDir = await mkdtemp(path.join(os.tmpdir(), 'ord-e2e-dark-text-'));
    // Theme B's quiet text is not that grey; the loading page must keep its own all the same.
    const content = await runAndChoose(
      tempDir,
      {},
      async (page) => {
        await openAppearance(page);
        await page.click('[data-segmented="theme"] [data-value="b"]');
        await page.click('[data-segmented="mode"] [data-value="light"]');
        // The light look is kept (with its own text), then the dark one replaces it.
        const file = path.join(tempDir, 'user-data', 'boot-background.json');
        await untilValue(
          () => readFile(file, 'utf8').catch(() => ''),
          (text) => text.includes('"text"'),
        );
        await page.click('[data-segmented="mode"] [data-value="dark"]');
      },
      (text) => text.includes('"color"') && !text.includes('"text"'),
    );
    expect(JSON.parse(content)).not.toHaveProperty('text');
    const second = await launchHeld(tempDir);
    expect((await firstFrame(second)).text).toBe('rgb(147, 147, 157)');
  }, 300_000);
});

describe('what the interface draws itself and what a video shows', () => {
  let launched: LaunchedApp | null = null;
  let page: Page;
  let render: { log: string[]; errors: string[] };

  afterEach(async () => {
    await launched?.close();
    launched = null;
  });

  /** The colour of the most opaque pixel of the first drawn waveform canvas. */
  function waveInk(): Promise<string> {
    return page.evaluate((selector) => {
      const canvas = document.querySelector<HTMLCanvasElement>(selector)!;
      const { data } = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height);
      let best = 0;
      for (let at = 3; at < data.length; at += 4) if (data[at]! > data[best + 3]!) best = at - 3;
      return `rgb(${data[best]}, ${data[best + 1]}, ${data[best + 2]})`;
    }, WAVE);
  }

  it('draws the waveform and the page background again when the mode changes', async () => {
    ({ launched, page, render } = await launchWithLongMap());
    await openStudioWith(
      page,
      true,
      () => undefined,
      () => {},
    );
    await page.waitForSelector(WAVE, { timeout: 60_000 });
    // System, under a dark computer: nothing but the computer's change then redraws the page, so
    // the canvases must redraw themselves when the mode changes.
    await page.emulateMedia({ colorScheme: 'dark' });
    await chooseMode(page, 'system');
    await closeSettings(page);
    await untilValue(
      () => shown(page),
      (state) => state.mode === 'dark',
    );
    const darkInk = await waveInk();
    const darkPage = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);

    await page.emulateMedia({ colorScheme: 'light' });
    await untilValue(
      () => shown(page),
      (state) => state.mode === 'light',
    );
    // The canvas is drawn again in the same turn the page changes, not at some later redraw.
    const lightInk = await waveInk();
    expect(lightInk).not.toBe(darkInk);
    // The waveform is drawn in the colour its clip has now.
    const clipInk = await page.evaluate(
      (selector) => getComputedStyle(document.querySelector(selector)!).color,
      WAVE,
    );
    expect(lightInk).toBe(clipInk);
    expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).not.toBe(
      darkPage,
    );
    expect(render.errors).toEqual([]);
  }, 300_000);

  it('shows the same frame in the preview and in an export, in Dark and in Light', async () => {
    ({ launched, page, render } = await launchWithLongMap());
    await openStudioWith(
      page,
      true,
      () => undefined,
      () => {},
    );
    const timeline = (await savedProject(page)).project.timeline;
    const from = onFrameGrid(playStart(timeline) + 1000);
    const tight = tightRange(from, { span: 3000, scenarios: [{ name: 'play', at: 1000 }] });
    const shownFrame = {} as Record<'dark' | 'light', Buffer>;
    for (const mode of ['dark', 'light'] as const) {
      await chooseMode(page, mode);
      await closeSettings(page);
      await page.evaluate(() => undefined);
      await openStudioWith(
        page,
        false,
        () => undefined,
        (project) => {
          project.inOut = { in: tight.start, out: tight.start + tight.comparison.span };
        },
      );
      await waitForPreview(page, (now) => now.ready && now.exact, 120_000);
      const { unequal, identical } = await comparePreviewWithExport(
        page,
        tight.start,
        tight.comparison,
      );
      expect(unequal, `the frames in ${mode}`).toEqual([]);
      expect(identical).toBe(1);
      expect(render.errors).toEqual([]);
      shownFrame[mode] = await previewPixels(page, from + 1000);
    }
    // The export equals the preview in each mode, so this also says the exported frame is the
    // same in both: the mode is no part of what a video shows.
    expect(shownFrame.light.equals(shownFrame.dark)).toBe(true);
  }, 900_000);

  it('has the dark values inside the dark regions and the light ones outside, in the built app', async () => {
    ({ launched, page, render } = await launchWithLongMap());
    await openStudioWith(
      page,
      true,
      () => undefined,
      () => {},
    );
    await chooseMode(page, 'light');
    await closeSettings(page);
    /** The colour of a probe that uses `token`, put in the element `inside` (the page's root when null), in `scheme` when given. */
    const probe = (
      token: string,
      inside: string | null,
      scheme: 'dark' | 'light' | null,
    ): Promise<string> =>
      page.evaluate(
        ([name, selector, forced]) => {
          const host = selector === null ? document.body : document.querySelector(selector)!;
          const span = document.createElement('span');
          if (forced !== null) span.style.colorScheme = forced;
          span.style.color = `var(${name})`;
          host.append(span);
          const colour = getComputedStyle(span).color;
          span.remove();
          return colour;
        },
        [token, inside, scheme] as const,
      );
    for (const token of ['--color-surface-1', '--color-text']) {
      const dark = await probe(token, null, 'dark');
      const light = await probe(token, null, 'light');
      expect(dark, token).not.toBe(light);
      // The video area of the playback screen is dark, its bar on top follows the mode.
      expect(await probe(token, '.playback > .playback-view', null), `${token} in the video`).toBe(
        dark,
      );
      expect(await probe(token, '.playback-top', null), `${token} in the top bar`).toBe(light);
      expect(await probe(token, '.playback', null), `${token} on the screen`).toBe(light);
    }
    // A banner of the library is dark too, with the page around it light.
    await page.click('[data-tip="Back to the library"]');
    await page.waitForSelector('#beatmap-sets[data-state="ready"] .library-set__in');
    for (const token of ['--color-surface-1', '--color-text']) {
      expect(await probe(token, '.library-set__in', null), `${token} in a banner`).toBe(
        await probe(token, null, 'dark'),
      );
      expect(await probe(token, '#beatmap-sets', null), `${token} around it`).toBe(
        await probe(token, null, 'light'),
      );
    }
  }, 300_000);
});
