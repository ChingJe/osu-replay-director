// End-to-end checks of the settings screen: it opens over the library and the player and gives
// them back as they were; every category's controls change and save the prefs (still there
// after a restart); the search finds settings in every category and marks the words; shortcut
// keys are rebound (with swap, keep both and reset, a click on another key moving the recording
// to it) and the keys follow; the steps to an osu! API key; the osu! API wizard against made-up answers (it works, the secret
// is refused, osu! cannot be reached); ffmpeg found and not found; no sideways scrolling at
// 1280×720 and 1920×1080.
import { mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { ElectronApplication, Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeZip } from '../test-support/archives.ts';
import { answerImportDialog, invoke, launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { waitForStableLayout } from './layout.ts';
import { waitForPlayback } from './player.ts';
import { clickTrackWav, syntheticOsuFile } from './synthetic-map.ts';
import { savedPrefs } from './saved.ts';
import { saveShot } from './shots.ts';
import { untilValue } from './timing.ts';

let launched: LaunchedApp;
let page: Page;

/** What the made-up answers of the main process say; changed by `setFake`. */
interface FakeState {
  api: 'ok' | 'unauthorized' | 'unreachable';
  ffmpeg: 'missing' | 'found';
  /** What `export.checkOutputFolder` answers: false as for a network share chosen elsewhere. */
  folderChosen: boolean;
  /** The reason the version, the updates and the skins cannot be read; null while they can. */
  unreadable: string | null;
}

/**
 * Answers the osu! API, ffmpeg and file picker channels in the main process with made-up data
 * (no network, no real ffmpeg), and every other channel as before.
 */
async function fakeAnswers(app: ElectronApplication): Promise<void> {
  await app.evaluate(({ ipcMain }) => {
    type Handler = (event: unknown, ...args: unknown[]) => unknown;
    const handlers = (ipcMain as unknown as { _invokeHandlers: Map<string, Handler> })
      ._invokeHandlers;
    const original = handlers.get('ord:invoke')!;
    const state = {
      api: 'ok',
      ffmpeg: 'missing',
      clientId: null as number | null,
      tested: false,
      folderChosen: true,
      unreadable: null as string | null,
      refreshes: 0,
    };
    const folderReads = ['app.info', 'updates.status', 'library.listSkins'];
    (globalThis as Record<string, unknown>).__settingsFake = state;
    const status = () => ({
      state: state.clientId === null ? 'notConfigured' : 'connected',
      clientId: state.clientId,
      requestsLastMinute: state.clientId === null ? 0 : 1,
      requestsPerMinute: 30,
      keychain: 'the test keychain',
      checkedAt: null,
    });
    const encoders = [
      'libx264',
      'h264_nvenc',
      'hevc_nvenc',
      'av1_nvenc',
      'h264_qsv',
      'hevc_qsv',
      'av1_qsv',
      'h264_amf',
      'hevc_amf',
      'av1_amf',
    ];
    const ffmpeg = (userChosen: boolean) =>
      state.ffmpeg === 'missing'
        ? { found: false, path: null, userChosen, version: null, encoders: [], aac: false }
        : {
            found: true,
            path: userChosen ? '/opt/fake/my-ffmpeg' : '/opt/fake/ffmpeg',
            userChosen,
            version: '7.1',
            encoders: encoders.map((encoder) => ({
              encoder,
              state: !state.tested
                ? 'untested'
                : encoder === 'libx264' || encoder === 'h264_nvenc'
                  ? 'available'
                  : encoder.endsWith('_nvenc')
                    ? 'failed'
                    : 'missing',
            })),
            aac: true,
          };
    let chosen = false;
    const fail = (code: string, message: string) => ({ ok: false, error: { code, message } });
    const answer = (channel: string, request: Record<string, unknown>): unknown => {
      switch (channel) {
        case 'osuApi.status':
        case 'osuApi.test':
          return { ok: true, value: status() };
        case 'osuApi.connect':
          if (state.api === 'unauthorized') return fail('API_UNAUTHORIZED', 'Refused.');
          if (state.api === 'unreachable') return fail('API_UNREACHABLE', 'Offline.');
          state.clientId = request.clientId as number;
          return { ok: true, value: status() };
        case 'osuApi.disconnect':
          state.clientId = null;
          return { ok: true, value: status() };
        case 'ffmpeg.status':
          return { ok: true, value: ffmpeg(chosen) };
        case 'ffmpeg.refresh':
          state.refreshes++;
          return { ok: true, value: ffmpeg(chosen) };
        case 'ffmpeg.configure':
          chosen = request.token !== null;
          return { ok: true, value: ffmpeg(chosen) };
        case 'ffmpeg.testEncoders':
          state.tested = true;
          return { ok: true, value: ffmpeg(chosen) };
        case 'dialog.pickExecutable':
          return { ok: true, value: 'e'.repeat(32) };
        case 'dialog.pickOutputFolder':
          return { ok: true, value: '/home/me/Videos/replays' };
        case 'export.checkOutputFolder':
          return { ok: true, value: state.folderChosen };
        default:
          return undefined;
      }
    };
    // Many more skins than the skin list has room for, to show that it scrolls.
    const extraSkins = Array.from({ length: 45 }, (_, index) => ({
      id: `library:many-skins-${index}`,
      name: `Extra skin ${index + 1}`,
      author: 'Test',
      builtin: false,
    }));
    handlers.set('ord:invoke', (event, channel, request) => {
      if (state.unreadable !== null && folderReads.includes(String(channel)))
        return fail('FOLDER_UNREACHABLE', state.unreadable);
      if (channel === 'library.listSkins') {
        return Promise.resolve(original(event, channel, request)).then((result) => {
          const listed = result as { ok: boolean; value?: unknown[] };
          return listed.ok
            ? { ...listed, value: [...(listed.value ?? []), ...extraSkins] }
            : listed;
        });
      }
      const value = answer(String(channel), (request ?? {}) as Record<string, unknown>);
      return value === undefined ? original(event, channel, request) : value;
    });
  });
}

/** How many times the page asked ffmpeg to be looked for again (`ffmpeg.refresh`). */
function fakeRefreshes(): Promise<number> {
  return launched.app.evaluate(
    () =>
      (globalThis as unknown as Record<string, { refreshes: number }>).__settingsFake!.refreshes,
  );
}

async function setFake(change: Partial<FakeState>): Promise<void> {
  await launched.app.evaluate((_electron, next) => {
    Object.assign(
      (globalThis as unknown as Record<string, Record<string, unknown>>).__settingsFake!,
      next,
    );
  }, change);
}

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
  await page.setViewportSize({ width: 1280, height: 720 });
  await fakeAnswers(launched.app);
  await recordOpenedFolders(launched.app);
});

afterAll(async () => {
  await launched?.close();
});

/** Records the folders the app opens in the file manager instead of opening them. */
async function recordOpenedFolders(app: ElectronApplication): Promise<void> {
  await app.evaluate(({ shell }) => {
    const opened: string[] = [];
    (globalThis as unknown as { openedFolders: string[] }).openedFolders = opened;
    shell.openPath = async (folder: string) => {
      opened.push(folder);
      return '';
    };
  });
}

/** The folders opened since `recordOpenedFolders`. */
function openedFolders(): Promise<string[]> {
  return launched.app.evaluate(
    () => (globalThis as unknown as { openedFolders: string[] }).openedFolders,
  );
}

/** The prefs as stored. */
function stored(): Promise<Record<string, unknown>> {
  return savedPrefs(page);
}

async function openSettings(category: string): Promise<void> {
  if (!(await page.$('.settings'))) await page.click('#settings-button');
  await page.waitForSelector('.settings');
  await page.click(`[data-category="${category}"]`);
  await page.waitForSelector(`.settings__page[data-category="${category}"]`);
}

async function closeSettings(): Promise<void> {
  await page.click('[data-settings="close"]');
  await page.waitForSelector('.settings', { state: 'detached' });
}

/** Sets a range input's value as a user dragging it would. */
async function slide(name: string, value: number): Promise<void> {
  await page.$eval(
    `[data-setting-slider="${name}"]`,
    (input, next) => {
      (input as HTMLInputElement).value = String(next);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    },
    value,
  );
}

async function shot(name: string): Promise<void> {
  await waitForStableLayout(page, ['.settings__page']);
  await saveShot(page, name);
}

/** The key the settings show for shortcut row `id`. */
function keyOf(id: string): Promise<string | null> {
  return page.textContent(`[data-shortcut-key="${id}"]`);
}

/** Clicks shortcut row `id`'s key and presses `key`. */
async function rebind(id: string, key: string): Promise<void> {
  await page.click(`[data-shortcut-key="${id}"]`);
  await page.waitForSelector(`[data-shortcut-key="${id}"].is-recording`);
  await page.keyboard.press(key);
}

describe('the settings screen', () => {
  it('opens from the gear over the library and gives it back as it was', async () => {
    await page.waitForSelector('#beatmap-sets[data-state="ready"]');
    await page.fill('#library-search', 'kept text');
    await page.click('#settings-button');
    await page.waitForSelector('.settings');
    // The gear opens the settings directly; no menu.
    expect(await page.$('[role="menu"]')).toBeNull();
    expect(await page.evaluate(() => document.querySelector<HTMLElement>('#app')!.inert)).toBe(
      true,
    );
    // Keys go to the settings, not to the library behind.
    await page.keyboard.press('Escape');
    await page.waitForSelector('.settings', { state: 'detached' });
    expect(await page.inputValue('#library-search')).toBe('kept text');
    expect(await page.evaluate(() => document.querySelector<HTMLElement>('#app')!.inert)).toBe(
      false,
    );
    await page.fill('#library-search', '');
  });

  it('shows the version, and the library and cache folders, which it opens', async () => {
    await openSettings('general');
    await page.waitForFunction(() => !document.querySelector('[data-setting="version"] .spinner'));
    expect(await page.textContent('.settings [data-field="version"]')).toMatch(
      /^\d+\.\d+\.\d+ · \w+/,
    );
    await page.waitForFunction(
      (dir) =>
        document.querySelector('[data-setting="data-folder"] [data-field="path"]')?.textContent ===
        dir,
      launched.dataDir,
    );
    await page.click('[data-setting="data-folder"] [data-action="open-library-folder"]');
    // The cache folder's path is shown the way the library's is.
    const cacheDir = path.join(launched.tempDir, 'cache');
    await page.waitForFunction(
      (dir) =>
        document.querySelector('[data-setting="cache-folder"] [data-field="path"]')?.textContent ===
        dir,
      cacheDir,
    );
    // The cache folder is made when first needed: until then there is nothing to open.
    await rm(cacheDir, { recursive: true, force: true });
    await page.click('[data-setting="cache-folder"] [data-action="open-cache-folder"]');
    await page.waitForFunction(() =>
      [...document.querySelectorAll('.toast')].some((toast) =>
        toast.textContent?.includes('The cache folder does not exist'),
      ),
    );
    await mkdir(cacheDir, { recursive: true });
    await page.click('[data-setting="cache-folder"] [data-action="open-cache-folder"]');
    await expect.poll(openedFolders).toEqual([launched.dataDir, cacheDir]);
    await shot('settings-general.png');
  });

  it('searches every category with /, marking the words', async () => {
    await page.click('[data-category="general"]');
    await page.keyboard.press('Slash');
    expect(await page.evaluate(() => document.activeElement?.id)).toBe('settings-search');
    await page.keyboard.type('blur');
    await page.waitForSelector('.settings__page[data-category="search"]');
    const found = await page.$$eval('.settings__page [data-setting]', (rows) =>
      rows.map((row) => row.getAttribute('data-setting')),
    );
    expect(found).toEqual(['backdrop', 'motion-blur']);
    expect(await page.textContent('[data-field="search-count"]')).toContain('2 settings');
    // Grouped under their categories, which the list counts.
    expect(
      await page.$$eval('[data-result-category]', (links) => links.map((link) => link.textContent)),
    ).toEqual(['Appearance', 'Video export']);
    expect(await page.textContent('[data-category="video"] .settings__count')).toBe('1');
    expect(
      await page.$$eval('.settings__page mark', (marks) => marks.map((m) => m.textContent)),
    ).toContain('blur');
    await shot('settings-search.png');
    // Esc empties the search first; a result's category opens it.
    await page.keyboard.press('Escape');
    expect(await page.inputValue('#settings-search')).toBe('');
    // The frames in flight to ffmpeg are no longer a row to find.
    for (const query of ['frames', 'ffmpeg']) {
      await page.fill('#settings-search', query);
      await page.waitForSelector('.settings__page[data-category="search"] [data-setting]');
      const rows = await page.$$eval('.settings__page [data-setting]', (all) =>
        all.map((row) => row.getAttribute('data-setting')),
      );
      expect(rows, query).not.toContain('ffmpeg-frames');
      expect(await page.textContent('.settings__page'), query).not.toContain('in flight');
    }
    await page.fill('#settings-search', 'keychain');
    await page.waitForSelector('[data-setting="api"]');
    await page.click('[data-result-category="api"]');
    await page.waitForSelector('.settings__page[data-category="api"]');
  });

  it('chooses how long online data is kept and saves it', async () => {
    await openSettings('api');
    const select = '[data-setting="api-refresh"] [data-select="api-refresh"]';
    expect(await page.textContent(`${select} .select__btn`)).toContain('1 hour (default)');
    await page.click(`${select} .select__btn`);
    await page.click(`${select} [role="option"][data-value="900000"]`);
    expect(await page.textContent(`${select} .select__btn`)).toContain('15 minutes');
    expect((await stored()).apiRefreshMs).toBe(900_000);
    await page.click(`${select} .select__btn`);
    await page.click(`${select} [role="option"][data-value="3600000"]`);
    // The default is not written: the setting is back to what an old settings file means.
    expect((await stored()).apiRefreshMs).toBeUndefined();
  });

  it('changes and saves the appearance', async () => {
    await openSettings('appearance');
    await page.click('[data-segmented="theme"] [data-value="b"]');
    expect(await page.getAttribute('html', 'data-theme')).toBe('b');
    await page.click('[data-segmented="list-style"] [data-value="grid"]');
    expect(await page.getAttribute('html', 'data-list-style')).toBe('grid');
    await slide('backdrop-dim', 50);
    expect(((await stored()).appearance as { theme: string }).theme).toBe('b');
    await shot('settings-appearance.png');
  });

  it('changes and saves the playback settings', async () => {
    await openSettings('playback');
    await page.waitForSelector('[data-setting="skin"] [data-select="skin"]');
    await page.click('[data-setting="show-hit300"] [data-switch="showHit300"]');
    await page.click('[data-segmented="auto-cursor"] [data-value="dancer"]');
    await slide('background-dim', 40);
    await slide('cursor-size', 1.5);
    await page.click('[data-setting="automatic-cursor-size"] [data-switch="automaticCursorSize"]');
    await slide('audio-offset', 20);
    await slide('volume-master', 70);
    await page.click(
      '[data-setting="ignore-beatmap-colours"] [data-switch="ignoreBeatmapColours"]',
    );
    await page.click(
      '[data-setting="ignore-beatmap-hitsounds"] [data-switch="ignoreBeatmapHitsounds"]',
    );
    await page.click('[data-setting="ignore-beatmap-skin"] [data-switch="ignoreBeatmapSkin"]');
    await page.click('[data-setting="skip-intro"] [data-switch="skipIntro"]');
    await page.click('[data-setting="beatmap-video"] [data-switch="beatmapVideo"]');
    await page.click('[data-setting="beatmap-storyboard"] [data-switch="beatmapStoryboard"]');
    expect(await page.textContent('[data-setting="audio-offset"] output')).toBe('+20 ms');
    const prefs = await stored();
    expect(prefs.showHit300).toBe(true);
    expect(prefs.playback).toEqual({
      backgroundDim: 40,
      cursorSize: 1.5,
      automaticCursorSize: true,
      audioOffsetMs: 20,
      ignoreBeatmapHitsounds: false,
      ignoreBeatmapColours: false,
      ignoreBeatmapSkin: false,
      skipIntro: false,
      beatmapVideo: false,
      beatmapStoryboard: false,
    });
    expect((prefs.volume as { master: number }).master).toBe(70);
    expect((prefs.auto as { cursor: { style: string } }).cursor.style).toBe('dancer');
    await shot('settings-playback.png');
  });

  it('scrolls a select list longer than the window', async () => {
    await openSettings('playback');
    const select = '[data-setting="skin"] [data-select="skin"]';
    const list = `${select} [role="listbox"]`;
    await page.click(`${select} .select__btn`);
    await page.waitForSelector(`${list}.is-open`);
    const options = await page.$$(`${list} [role="option"]`);
    expect(options.length).toBeGreaterThanOrEqual(45);
    const box = () =>
      page.$eval(list, (element) => {
        const rect = element.getBoundingClientRect();
        const style = getComputedStyle(element);
        const borders = parseFloat(style.borderLeftWidth) + parseFloat(style.borderRightWidth);
        return {
          top: rect.top,
          bottom: rect.bottom,
          scrollTop: element.scrollTop,
          scrollHeight: element.scrollHeight,
          clientHeight: element.clientHeight,
          scrollbarWidth: (element as HTMLElement).offsetWidth - element.clientWidth - borders,
          windowHeight: window.innerHeight,
        };
      });
    const opened = await box();
    expect(opened.top).toBeGreaterThanOrEqual(0);
    expect(opened.bottom).toBeLessThanOrEqual(opened.windowHeight);
    expect(opened.scrollHeight).toBeGreaterThan(opened.clientHeight);
    expect(opened.scrollbarWidth).toBeGreaterThan(0);

    /** Whether the focused option lies wholly inside the list's visible part. */
    const focusedInView = () =>
      page.$eval(list, (element) => {
        const item = document.activeElement as HTMLElement;
        if (!element.contains(item)) return null;
        const outer = element.getBoundingClientRect();
        const inner = item.getBoundingClientRect();
        return {
          label: item.textContent,
          visible: inner.top >= outer.top && inner.bottom <= outer.bottom,
        };
      });
    expect(await focusedInView()).toMatchObject({ visible: true });
    const start = await page.$$eval(`${list} [role="option"]`, (items) =>
      items.findIndex((item) => item === document.activeElement),
    );
    expect(start).toBeGreaterThanOrEqual(0);
    for (let index = start; index < options.length - 1; index++) {
      await page.keyboard.press('ArrowDown');
    }
    expect(await focusedInView()).toEqual({ label: 'Extra skin 45', visible: true });
    expect((await box()).scrollTop).toBeGreaterThan(0);
    await page.keyboard.press('Home');
    expect(await focusedInView()).toMatchObject({ visible: true });
    expect((await box()).scrollTop).toBe(0);
    await page.keyboard.press('End');
    expect(await focusedInView()).toEqual({ label: 'Extra skin 45', visible: true });
    await shot('settings-skin-list.png');

    // Opened again, the list shows the selected skin, not where it was scrolled to.
    await page.keyboard.press('Escape');
    await page.waitForSelector(`${list}.is-open`, { state: 'detached' });
    await page.click(`${select} .select__btn`);
    await page.waitForSelector(`${list}.is-open`);
    const reopened = await focusedInView();
    expect(reopened?.visible).toBe(true);
    expect(
      await page.$eval(`${list} [aria-selected="true"]`, (item) => item === document.activeElement),
    ).toBe(true);
    await page.keyboard.press('Escape');
    expect(await page.$(`${list}.is-open`)).toBeNull();
  });

  it('chooses Auto or Software only for the built-in encoder, which stays when the codec changes', async () => {
    await openSettings('video');
    const encoder = async () =>
      ((await stored()).export as { video: { encoder: unknown } }).video.encoder;
    expect(await page.$('[data-setting="hardware"]')).not.toBeNull();
    await page.click('[data-segmented="hardware"] [data-value="software"]');
    expect(await encoder()).toEqual({ kind: 'webcodecs', codec: 'h264', hardware: 'software' });
    await page.click('[data-segmented="codec"] [data-value="av1"]');
    expect(await encoder()).toEqual({ kind: 'webcodecs', codec: 'av1', hardware: 'software' });
    // Auto is the absence of the field, as in every earlier version.
    await page.click('[data-segmented="hardware"] [data-value="auto"]');
    expect(await encoder()).toEqual({ kind: 'webcodecs', codec: 'av1' });
    await page.click('[data-segmented="codec"] [data-value="h264"]');
    // The choice is the built-in encoder's: with ffmpeg the row is gone.
    await page.click('[data-segmented="encoder"] [data-value="ffmpeg"]');
    await page.waitForSelector('[data-setting="ffmpeg"]');
    expect(await page.$('[data-setting="hardware"]')).toBeNull();
    // Back to the defaults: nothing of the export settings is stored any more.
    await page.click('[data-segmented="encoder"] [data-value="webcodecs"]');
    await page.waitForSelector('[data-setting="hardware"]');
    expect((await stored()).export).toBeUndefined();
  });

  it('shows ffmpeg not found, then found with its encoders', async () => {
    await openSettings('video');
    expect(await page.getAttribute('[data-setting="encoder"] [data-tip]', 'data-tip')).toBe(
      'Built-in is usually the fastest (Opus audio). ffmpeg offers AAC, x264, HEVC and more options.',
    );
    expect(await page.$('[data-setting="codec"]')).not.toBeNull();
    expect(await page.$('[data-setting="ffmpeg"]')).toBeNull();
    await page.click('[data-segmented="encoder"] [data-value="ffmpeg"]');
    await page.waitForSelector('[data-ffmpeg="missing"]');
    expect(await page.textContent('[data-field="ffmpeg-state"]')).toContain('Not found');
    expect(await page.$('[data-setting="ffmpeg"] [data-note="warning"]')).not.toBeNull();
    expect(await page.$('[data-setting="codec"]')).toBeNull();
    // The hint says how to install it and to search again, and links to ffmpeg's download page.
    expect(await page.textContent('[data-field="ffmpeg-hint"]')).toContain(
      'then choose Search again.',
    );
    expect(await page.getAttribute('[data-field="ffmpeg-hint"] a', 'href')).toBe(
      'https://ffmpeg.org/download.html',
    );
    // The answer is kept for the run: Search again asks the main process once more, and the
    // row follows what it finds.
    const asked = await fakeRefreshes();
    await page.click('[data-action="ffmpeg-search"]');
    await page.waitForFunction(() =>
      document.querySelector('[data-action="ffmpeg-search"]:not([disabled])'),
    );
    expect(await fakeRefreshes()).toBe(asked + 1);
    expect(await page.$('[data-ffmpeg="missing"]')).not.toBeNull();
    await setFake({ ffmpeg: 'found' });
    await page.click('[data-action="ffmpeg-search"]');
    await page.waitForSelector('[data-ffmpeg="found"]');
    expect(await fakeRefreshes()).toBe(asked + 2);
    expect(await page.textContent('[data-setting="ffmpeg"] [data-field="path"]')).toBe(
      '/opt/fake/ffmpeg',
    );
    await setFake({ ffmpeg: 'missing' });
    await page.click('[data-action="ffmpeg-search"]');
    await page.waitForSelector('[data-ffmpeg="missing"]');
    // The audio is AAC with ffmpeg.
    expect(await page.$('[data-select="aac-bitrate"]')).not.toBeNull();
    await shot('settings-ffmpeg-missing.png');

    await setFake({ ffmpeg: 'found' });
    await page.click('[data-action="ffmpeg-browse"]');
    await page.waitForSelector('[data-ffmpeg="found"]');
    expect(await page.textContent('[data-field="ffmpeg-state"]')).toContain('Found · 7.1');
    expect(await page.textContent('[data-setting="ffmpeg"] [data-field="path"]')).toBe(
      '/opt/fake/my-ffmpeg',
    );
    await page.click('[data-action="ffmpeg-test"]');
    await page.waitForSelector('[data-field="ffmpeg-unusable"]');
    expect(await page.textContent('[data-field="ffmpeg-unusable"]')).toContain(
      'NVIDIA NVENC · HEVC (did not work)',
    );
    await page.click('[data-select="ffmpeg-encoder"] .select__btn');
    await page.click('.menu [role="option"]:has-text("NVIDIA NVENC · H.264")');
    const { video } = (await stored()).export as { video: { encoder: unknown } };
    expect(video.encoder).toEqual({ kind: 'ffmpeg', encoder: 'h264_nvenc', audioBitrate: 256_000 });
    await shot('settings-ffmpeg-found.png');
  });

  it('changes the picture, motion blur, loudness, folder and file name', async () => {
    await page.click('[data-segmented="fps"] [data-value="120"]');
    await page.click('[data-segmented="quality"] [data-value="archive"]');
    expect(await page.textContent('[data-field="bitrate"]')).toContain('at 1080p120');
    expect(await page.isHidden('[data-field="blur-details"]')).toBe(true);
    // The text beside the switch says its state, before and after it is toggled.
    const blurText = '.switch-row:has([data-switch="motion-blur"]) > span';
    expect(await page.getAttribute('[data-switch="motion-blur"]', 'aria-checked')).toBe('false');
    expect(await page.textContent(blurText)).toBe('Off');
    await page.click('[data-switch="motion-blur"]');
    expect(await page.getAttribute('[data-switch="motion-blur"]', 'aria-checked')).toBe('true');
    expect(await page.textContent(blurText)).toBe('On');
    await slide('blur-frames', 4);
    expect(await page.textContent('[data-setting-slider="blur-shutter"] + output')).toBe('100 %');
    await slide('blur-shutter', 40);
    expect(await page.textContent('[data-setting-slider="blur-shutter"] + output')).toBe('40 %');
    expect(await page.textContent('[data-field="blur-estimate"]')).toContain('480');
    expect(await page.textContent('[data-field="blur-estimate"]')).toContain('estimate');
    await page.click('[data-switch="loudness"]');
    await page.click('[data-action="output-folder"]');
    await page.waitForFunction(
      () =>
        document.querySelector('[data-setting="output-folder"] [data-field="path"]')
          ?.textContent === '/home/me/Videos/replays',
    );
    // A folder export.enqueue would not take (on a network share, kept by an earlier version)
    // is flagged until it is chosen again.
    const unchosen = '[data-setting="output-folder"] [data-field="output-folder-unchosen"]';
    await setFake({ folderChosen: false });
    await page.click('[data-action="output-folder"]');
    await page.waitForSelector(unchosen);
    await setFake({ folderChosen: true });
    await page.click('[data-action="output-folder"]');
    await page.waitForSelector(unchosen, { state: 'detached' });

    await page.fill('[data-field="file-name"]', '{title}: {bogus} ');
    await page.click('[data-token="mods"]');
    expect(await page.inputValue('[data-field="file-name"]')).toBe('{title}: {bogus} {mods}');
    expect(await page.textContent('[data-field="file-name-preview"]')).toBe(
      'Sample Song {bogus} HDDT.mp4',
    );
    const warnings = await page.$$eval('[data-field="file-name-warnings"] li', (items) =>
      items.map((item) => item.textContent),
    );
    expect(warnings).toEqual([
      'Unknown token {bogus}: left as written.',
      'Characters not allowed in file names (such as / \\ : * ? " < > |) are removed.',
    ]);
    const prefs = (await stored()).export as {
      video: {
        fps: number;
        quality: string;
        motionBlur: { enabled: boolean; frames: number; shutter: number };
      };
      timeline: { mix: { master: { normalize: boolean } } };
      output: { folder: string; fileNameTemplate: string };
    };
    expect(prefs.video.fps).toBe(120);
    expect(prefs.video.quality).toBe('archive');
    expect(prefs.video.motionBlur).toMatchObject({ enabled: true, frames: 4, shutter: 0.4 });
    expect(prefs.timeline.mix.master.normalize).toBe(false);
    // Only the rules the page can change are kept; the others are the program's defaults.
    expect(prefs.timeline).toEqual({ mix: { master: { normalize: false } } });
    expect(prefs.output).toEqual({
      folder: '/home/me/Videos/replays',
      fileNameTemplate: '{title}: {bogus} {mods}',
    });
    // The loudness row says it is for new projects (a project keeps its own, in its master bus).
    const loudness = '[data-setting="loudness"]';
    expect(await page.textContent(loudness)).toContain('New projects');
    await page.locator(loudness).scrollIntoViewIfNeeded();
    await shot('settings-video.png');
    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.locator(loudness).scrollIntoViewIfNeeded();
    await shot('settings-video-1920.png');
    await page.setViewportSize({ width: 1280, height: 720 });
  });

  it('chooses the music under the intro cards for new projects, and has no card transitions row', async () => {
    const row = '[data-setting="intro-music"]';
    await page.locator(row).scrollIntoViewIfNeeded();
    const tip = await page.getAttribute(`${row} [data-tip]`, 'data-tip');
    expect(tip).toContain('New projects only');
    expect(tip).toContain('Media › Project');
    // The stored prefs keep only what was changed: none until then.
    const music = async (): Promise<string> =>
      ((await stored()).export as { timeline?: { intro?: { music?: string } } } | undefined)
        ?.timeline?.intro?.music ?? 'none';
    expect(await music()).toBe('none');
    await page.click(`${row} [data-segmented="intro-music"] [data-value="preview"]`);
    expect(await music()).toBe('preview');
    // Card transitions are made on the time line (the Transitions tab), not in the settings.
    expect(await page.locator('[data-setting="card-transition"]').count()).toBe(0);
    expect(await page.textContent('.settings__page')).not.toContain('Card transitions');
    await shot('settings-intro-music.png');
    await page.click(`${row} [data-segmented="intro-music"] [data-value="none"]`);
    expect(await music()).toBe('none');
  });

  it('sets how long a picture lasts on the timeline, kept between 1 and 600 seconds', async () => {
    await openSettings('media');
    const row = '[data-setting="media-picture-length"]';
    const field = page.locator(`${row} [data-field="media-picture-seconds"]`);
    await field.waitFor();
    const seconds = async (): Promise<number | undefined> =>
      ((await stored()).media as { pictureSeconds?: number } | undefined)?.pictureSeconds;
    // Five by default, so nothing is stored until it is changed.
    expect(await field.inputValue()).toBe('5');
    expect(await seconds()).toBeUndefined();
    await field.fill('7.5');
    await field.press('Enter');
    await expect.poll(seconds).toBe(7.5);
    // Out of range it is taken at the nearest end.
    await field.fill('9999');
    await field.press('Enter');
    await expect.poll(seconds).toBe(600);
    await page.waitForFunction(
      (selector) => document.querySelector<HTMLInputElement>(selector)?.value === '600',
      `${row} [data-field="media-picture-seconds"]`,
    );
    await field.fill('0');
    await field.press('Enter');
    await expect.poll(seconds).toBe(1);
    await shot('settings-picture-length.png');
    await field.fill('5');
    await field.press('Enter');
    await expect.poll(seconds).toBeUndefined();
  });

  it('sets the studio memory limit and the ffmpeg threads, which apply at once and are the computer’s', async () => {
    await openSettings('performance');
    const memory = '[data-setting="studio-memory"] [data-select="studio-memory"]';
    const threads = '[data-setting="ffmpeg-threads"] [data-select="ffmpeg-threads"]';
    const pictures = '[data-setting="library-pictures"] [data-select="library-pictures"]';
    const pictureLimit = (): Promise<number> =>
      page.evaluate(() => window.__ordTestMedia!.memory().pictureLimit);
    const performance = async (): Promise<Record<string, number> | undefined> =>
      (await stored()).performance as Record<string, number> | undefined;
    const limit = (): Promise<number> => page.evaluate(() => window.__ordTestMedia!.memory().limit);
    // The defaults are marked, and nothing is stored for them.
    expect(await page.textContent(`${memory} .select__btn`)).toContain('1.5 GB (default)');
    expect(await page.textContent(`${threads} .select__btn`)).toContain('Automatic (default)');
    expect(await page.textContent(`${pictures} .select__btn`)).toContain('128 MB (default)');
    expect(await performance()).toBeUndefined();
    // The frames in flight to ffmpeg are no longer a setting.
    expect(await page.$$('[data-setting="ffmpeg-frames"]')).toHaveLength(0);
    expect(await limit()).toBe(1536 * 1024 * 1024);
    expect(await pictureLimit()).toBe(128 * 1024 * 1024);
    // Every step is offered: 32, 64, 128, 256 and 512 MB.
    await page.click(`${pictures} .select__btn`);
    const steps = await page.evaluate(() => {
      const open = [...document.querySelectorAll('.menu')].find(
        (menu) =>
          menu.getClientRects().length > 0 && getComputedStyle(menu).visibility !== 'hidden',
      );
      return [...(open?.querySelectorAll('[role="option"]') ?? [])].map((option) =>
        option.getAttribute('data-value'),
      );
    });
    expect(steps).toEqual(['32', '64', '128', '256', '512']);
    // It applies at once, and the other rows keep their own values.
    await page.click('.menu [role="option"][data-value="64"] >> visible=true');
    await expect.poll(performance).toEqual({ libraryPictureCacheMb: 64 });
    expect(await pictureLimit()).toBe(64 * 1024 * 1024);
    expect(await limit()).toBe(1536 * 1024 * 1024);
    // The tip says what lowering it costs.
    expect(
      await page.getAttribute('[data-setting="studio-memory"] [data-tip]', 'data-tip'),
    ).toContain('jumping back to a place you left decodes it again');
    await page.click(`${memory} .select__btn`);
    await page.click('.menu [role="option"][data-value="512"]');
    await expect.poll(performance).toEqual({ libraryPictureCacheMb: 64, studioMemoryMb: 512 });
    // Applied with no restart: the media caches have the new limit.
    expect(await limit()).toBe(512 * 1024 * 1024);
    await page.click(`${threads} .select__btn`);
    // The earlier menus stay in the page, hidden, with options of the same values.
    await page.click('.menu [role="option"][data-value="4"] >> visible=true');
    await expect.poll(performance).toEqual({
      libraryPictureCacheMb: 64,
      studioMemoryMb: 512,
      ffmpegThreads: 4,
    });
    expect(
      await page.getAttribute('[data-setting="ffmpeg-threads"] [data-tip]', 'data-tip'),
    ).toContain('Fewer threads use less memory and encode slower');
    // They belong to this computer: not in the settings that go with the user.
    const { portable } = await invoke(page, 'settings.read', {});
    expect(portable ?? {}).not.toHaveProperty('performance');
    await shot('settings-performance.png');
    // A raised limit applies as well; this one stays for the restart check below.
    await page.click(`${memory} .select__btn`);
    await page.click('.menu [role="option"][data-value="768"]');
    await expect.poll(limit).toBe(768 * 1024 * 1024);
    await page.click(`${threads} .select__btn`);
    await page.click('.menu [role="option"][data-value="0"] >> visible=true');
    await expect.poll(performance).toEqual({ libraryPictureCacheMb: 64, studioMemoryMb: 768 });
  });

  it('rebinds a shortcut key, which the keys and the F1 list then use', async () => {
    await openSettings('shortcuts');
    expect(await keyOf('player.toggleHud')).toBe('H');
    await rebind('player.toggleHud', 'KeyJ');
    await page.waitForFunction(
      () => document.querySelector('[data-shortcut-key="player.toggleHud"]')?.textContent === 'J',
    );
    expect(await page.textContent('[data-shortcut="player.toggleHud"]')).toContain('default H');
    expect((await stored()).shortcuts).toEqual({
      'player.toggleHud': { code: 'KeyJ', shift: false },
    });
    // Esc cancels; Ctrl is the system's.
    await page.click('[data-shortcut-key="player.studio"]');
    await page.keyboard.press('Control+KeyK');
    await page.waitForSelector('.setting-keys__refused');
    await page.keyboard.press('Escape');
    await page.waitForSelector('.settings [data-shortcut-key="player.studio"]:not(.is-recording)');
    expect(await keyOf('player.studio')).toBe('E');
    // The shortcut list works while typing, so it takes no letter; no row takes Tab.
    await page.click('[data-shortcut-key="common.shortcuts"]');
    await page.keyboard.press('KeyK');
    expect(await page.textContent('.setting-keys__refused')).toContain('function key');
    await page.keyboard.press('Tab');
    expect(await page.textContent('.setting-keys__refused')).toContain('Tab moves the focus');
    await page.keyboard.press('Escape');
    expect(await keyOf('common.shortcuts')).toBe('F1');
    expect(await page.$('.settings')).not.toBeNull();
  });

  it('moves the recording to another key at one click, and keeps both keys', async () => {
    await openSettings('shortcuts');
    const keys = async () => [await keyOf('player.toggleHud'), await keyOf('player.studio')];
    const before = await keys();
    await page.click('[data-shortcut-key="player.toggleHud"]');
    await page.waitForSelector('[data-shortcut-key="player.toggleHud"].is-recording');
    // The press on the other key stops the first recording; its click starts the second.
    await page.click('[data-shortcut-key="player.studio"]');
    await page.waitForSelector('[data-shortcut-key="player.studio"].is-recording', {
      timeout: 5_000,
    });
    expect(await page.$('[data-shortcut-key="player.toggleHud"].is-recording')).toBeNull();
    await page.keyboard.press('Escape');
    await page.waitForSelector('.settings [data-shortcut-key="player.studio"]:not(.is-recording)');
    expect(await keys()).toEqual(before);
  });

  it('swaps or keeps a key that clashes, and refuses a key that cannot change', async () => {
    await rebind('player.studio', 'KeyJ');
    await page.waitForSelector('[data-conflict="player.studio"]');
    expect(await page.textContent('[data-conflict="player.studio"]')).toContain(
      'J is already used by “Hide or show the HUD”',
    );
    await page.click('[data-action="conflict-swap"]');
    await page.waitForSelector('[data-conflict]', { state: 'detached' });
    expect([await keyOf('player.studio'), await keyOf('player.toggleHud')]).toEqual(['J', 'E']);

    await rebind('player.playPause', 'KeyJ');
    await page.click('[data-action="conflict-keep"]');
    await page.waitForSelector('[data-field="shortcut-conflicts"]');
    expect(await page.textContent('[data-field="shortcut-conflicts"]')).toContain(
      'J is used by “Play / pause” and “Edit video on / off (back to the playback view)”',
    );
    expect(await page.$$eval('.setting-key.is-conflict', (keys) => keys.length)).toBe(2);
    await shot('settings-shortcuts.png');

    // The arrow keys cannot change, so ← is refused for another row.
    await rebind('player.studio', 'ArrowLeft');
    expect(await page.textContent('[data-conflict="player.studio"]')).toContain(
      'which cannot be changed',
    );
    expect(await page.$('[data-action="conflict-swap"]')).toBeNull();
    await page.click('[data-action="conflict-cancel"]');

    await page.click('[data-action="shortcuts-reset-all"]');
    await page.waitForSelector('[data-field="shortcut-conflicts"]', { state: 'detached' });
    expect((await stored()).shortcuts ?? {}).toEqual({});
    expect(await keyOf('player.toggleHud')).toBe('H');
  });

  it('switches the timeline keys between the two presets, rebinds one and lists the current set', async () => {
    await openSettings('shortcuts');
    expect(await keyOf('studio.link')).toBe('Ctrl+L');
    await page.click('[data-segmented="timeline-keymap"] [data-value="resolve"]');
    await page.waitForFunction(
      () =>
        document.querySelector('[data-shortcut-key="studio.link"]')?.textContent === 'Ctrl+Alt+L',
    );
    expect(await keyOf('studio.ungroup')).toBe('Ctrl+Alt+Shift+G');
    expect(await keyOf('studio.selectTool')).toBe('A');
    expect((await stored()).keymap).toBe('resolve');

    // A timeline key may have Ctrl and Alt; a key of another screen may not.
    await rebind('studio.snap', 'Control+Alt+KeyQ');
    await page.waitForFunction(
      () =>
        document.querySelector('[data-shortcut-key="studio.snap"]')?.textContent === 'Ctrl+Alt+Q',
    );
    expect(((await stored()).shortcuts as Record<string, unknown>)['studio.snap']).toEqual({
      code: 'KeyQ',
      shift: false,
      ctrl: true,
      alt: true,
    });
    await page.click('[data-shortcut-key="player.toggleHud"]');
    await page.keyboard.press('Control+KeyK');
    await page.waitForSelector('.setting-keys__refused');
    await page.keyboard.press('Escape');

    // A clash inside the timeline is offered as a swap; the program's own keys are refused.
    await rebind('studio.razorTool', 'KeyA');
    await page.waitForSelector('[data-conflict="studio.razorTool"]');
    expect(await page.textContent('[data-conflict="studio.razorTool"]')).toContain(
      'Selection tool',
    );
    await page.click('[data-action="conflict-cancel"]');
    await page.click('[data-shortcut-key="studio.razorTool"]');
    await page.keyboard.press('KeyH');
    expect(await page.textContent('.setting-keys__refused')).toContain('used everywhere');
    await page.keyboard.press('Escape');

    // F1 lists the timeline's keys of the preset in force.
    await page.keyboard.press('F1');
    await page.waitForSelector('.shortcut-sheet');
    const sheet = await page.textContent('.shortcut-sheet');
    expect(sheet).toContain('Timeline (DaVinci Resolve)');
    expect(sheet).toContain('Ctrl+Alt+L');
    await page.keyboard.press('Escape');

    // Switching the preset drops the keys rebound on the timeline.
    await page.click('[data-segmented="timeline-keymap"] [data-value="premiere"]');
    await page.waitForFunction(
      () => document.querySelector('[data-shortcut-key="studio.snap"]')?.textContent === 'S',
    );
    expect(await keyOf('studio.link')).toBe('Ctrl+L');
    expect((await stored()).shortcuts ?? {}).toEqual({});
  });

  it('finds shortcuts by their text in the search', async () => {
    await page.fill('#settings-search', 'fullscreen');
    await page.waitForSelector(
      '.settings__page[data-category="search"] [data-setting="shortcuts"]',
    );
    expect(
      await page.$$eval('[data-setting="shortcuts"] tr[data-shortcut]', (rows) =>
        rows.map((row) => row.getAttribute('data-shortcut')),
      ),
    ).toEqual(['', '']);
    // The player's Esc, and the window's F11; neither can change.
    expect(
      await page.$$eval('[data-setting="shortcuts"] tr[data-shortcut=""]', (rows) =>
        rows.map((row) => row.textContent),
      ),
    ).toEqual([expect.stringContaining('Back to the library'), expect.stringContaining('F11')]);
    expect(await page.$('[data-setting="shortcuts"] tr[data-rebindable="true"]')).toBeNull();
    await page.fill('#settings-search', '');
    await page.click('[data-category="shortcuts"]');
    await rebind('library.search', 'KeyK');
    await page.waitForFunction(
      () => document.querySelector('[data-shortcut-key="library.search"]')?.textContent === 'K',
    );
    await closeSettings();
    // The library's search is on K now, and / does nothing.
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press('Slash');
    expect(await page.evaluate(() => document.activeElement?.id)).not.toBe('library-search');
    await page.keyboard.press('KeyK');
    expect(await page.evaluate(() => document.activeElement?.id)).toBe('library-search');
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press('F1');
    await page.waitForSelector('dialog[data-dialog="shortcuts"][open]');
    expect(await page.textContent('dialog[data-dialog="shortcuts"]')).toContain('KSearch');
    await page.keyboard.press('Escape');
  });

  it('shows how to get an osu! API key: the words, the animation and what it adds', async () => {
    await openSettings('api');
    await page.waitForSelector('[data-api="wizard"][data-step="1"]');
    expect(await page.textContent('.settings__lead')).toBe(
      'Optional and free. You make a key on the osu! website and paste it here.',
    );
    expect(
      await page.$$eval('.setting-wizard__list li', (lines) => lines.map((li) => li.textContent)),
    ).toEqual([
      'Open the osu! account settings: the button below, or your picture → Settings on the website.',
      'Under OAuth, press New OAuth Application. Any name will do; leave Application Callback URLs empty.',
      'Press Show client secret and copy the Client ID and the Client Secret. The website shows the secret only right after registering; if you missed it, press Reset client secret there.',
    ]);
    expect(await page.textContent('.settings__page')).not.toContain('localhost');

    // The card and the leaderboard are drawn, and the dialog of a score link is laid out.
    await page.waitForFunction(() => {
      /** Whether each of `parts` ([x, y, width, height] of 1) of the picture has something in it. */
      const drawn = (selector: string, parts: [number, number, number, number][]): boolean => {
        const canvas = document.querySelector<HTMLCanvasElement>(selector);
        const context = canvas?.getContext('2d');
        return (
          !!canvas &&
          !!context &&
          parts.every(([x, y, width, height]) => {
            const { data } = context.getImageData(
              Math.round(x * canvas.width),
              Math.round(y * canvas.height),
              Math.round(width * canvas.width),
              Math.round(height * canvas.height),
            );
            return data.some((value, index) => index % 4 === 3 && value > 0);
          })
        );
      };
      return (
        drawn('[data-api-adds="cards"] canvas', [
          // The picture of the player, and the plays of the months.
          [0.17, 0.2, 0.08, 0.15],
          [0.2, 0.5, 0.6, 0.25],
        ]) &&
        drawn('[data-api-adds="leaderboard"] canvas', [
          // The first row's name, and the row of the play.
          [0.25, 0.02, 0.2, 0.12],
          [0.3, 0.62, 0.4, 0.12],
        ]) &&
        document.querySelector('[data-api-adds="score-link"] .score-link__card') !== null
      );
    });

    const caption = (): Promise<string | null> => page.textContent('.key-steps__caption');
    const picture = (): Promise<string> => page.innerHTML('.key-steps__picture');
    // It plays by itself.
    await page.click('[data-key-step="1"]');
    await page.waitForSelector('[data-key-step="2"][aria-current="step"]');
    await page.click('[data-action="key-steps-play"][aria-label="Pause"]');
    await page.waitForSelector('[data-action="key-steps-play"][aria-label="Play"]');
    const captions = [
      'Click your picture, then Settings',
      'Under OAuth, press New OAuth Application',
      'Type any name and press Register application',
      'Press Show client secret and copy both',
      'Paste the id and the secret here',
    ];
    const box = async (selector: string) => (await page.locator(selector).boundingBox())!;
    for (const [size, width] of [
      ['wide', 1280],
      ['narrow', 640],
    ] as const) {
      await page.setViewportSize({ width, height: 720 });
      const heights = new Set<number>();
      for (const [i, words] of captions.entries()) {
        await page.click(`[data-key-step="${i + 1}"][aria-label="Step ${i + 1}: ${words}"]`);
        expect(await caption()).toBe(`${i + 1}. ${words}`);
        heights.add((await box('.key-steps')).height);
        await shot(`settings-api-step-${i + 1}-${size}.png`);
      }
      expect([...heights], `the heights of the animation, ${size}`).toHaveLength(1);
      const text = await box('.setting-wizard__text');
      const animation = await box('.key-steps');
      if (size === 'wide') expect(animation.x).toBeGreaterThanOrEqual(text.x + text.width);
      else expect(animation.y).toBeGreaterThanOrEqual(text.y + text.height);
      const cut = await page.$$eval(
        '.settings__content, .setting-wizard, .setting-wizard *, .api-adds, .api-adds__window',
        (elements) =>
          elements
            .filter((element) => element instanceof HTMLElement)
            .filter(
              (element) =>
                element.scrollWidth > element.clientWidth + 1 &&
                getComputedStyle(element).display !== 'inline',
            )
            .map((element) => element.className),
      );
      expect(cut, size).toEqual([]);
    }
    await page.setViewportSize({ width: 1280, height: 720 });
    const paused = await picture();
    await page.click('[data-action="key-steps-play"][aria-label="Play"]');
    await untilValue(picture, (now) => now !== paused);
    await closeSettings();

    await page.emulateMedia({ reducedMotion: 'reduce' });
    await openSettings('api');
    await page.waitForSelector('[data-action="key-steps-play"][aria-label="Play"]');
    expect(await caption()).toBe(`1. ${captions[0]}`);
    await page.emulateMedia({ reducedMotion: null });
    await closeSettings();
  });

  it('sets up the osu! API: a refused secret, osu! unreachable, then working', async () => {
    await openSettings('api');
    await page.waitForSelector('[data-api="wizard"][data-step="1"]');
    expect(await page.getAttribute('[data-action="api-open-site"]', 'href')).toBe(
      'https://osu.ppy.sh/home/account/edit#oauth',
    );
    await shot('settings-api-wizard.png');
    await page.click('[data-action="api-next"]');
    await page.waitForSelector('[data-api="wizard"][data-step="2"]');
    await page.fill('#api-client-id', 'abc');
    expect(await page.textContent('.setting-wizard__hint')).toBe('The client id is a number.');
    expect(await page.isDisabled('[data-action="api-next"]')).toBe(true);
    await page.fill('#api-client-id', '12345');
    await page.fill('#api-secret', 'x'.repeat(40));
    expect(await page.getAttribute('#api-secret', 'type')).toBe('password');
    await page.click('[data-action="api-show-secret"]');
    expect(await page.getAttribute('#api-secret', 'type')).toBe('text');
    // The risk note under the Secret field names the keychain and has a "?" to the manual.
    expect(await page.textContent('[data-api="wizard"] [data-note="info"]')).toContain(
      'Treat the secret like a password.',
    );
    expect(await page.textContent('[data-api="wizard"] [data-note="info"]')).toContain(
      'encrypted with the test keychain.',
    );
    expect(
      await page.$('[data-api="wizard"] [data-note="info"] [data-help="settings-api-secret"]'),
    ).not.toBeNull();
    await shot('settings-api-wizard-secret.png');
    await page.click('[data-action="api-next"]');
    await page.waitForSelector('[data-api="wizard"][data-step="3"]');

    await setFake({ api: 'unauthorized' });
    await page.click('[data-action="api-connect"]');
    await page.waitForSelector('[data-field="api-error"][data-code="API_UNAUTHORIZED"]');
    expect(await page.textContent('[data-field="api-error"]')).toContain('refused');
    expect(await page.isDisabled('[data-action="api-finish"]')).toBe(true);

    await setFake({ api: 'unreachable' });
    await page.click('[data-action="api-connect"]');
    await page.waitForSelector('[data-field="api-error"][data-code="API_UNREACHABLE"]');
    expect(await page.textContent('[data-field="api-error"]')).toContain('could not be reached');

    await setFake({ api: 'ok' });
    await page.click('[data-action="api-connect"]');
    await page.waitForSelector('[data-api="wizard"] [data-note="success"]');
    // Once stored in the keychain, the secret is no longer kept by the page: there is nothing
    // left to test with.
    expect(await page.isDisabled('[data-action="api-connect"]')).toBe(true);
    await page.click('[data-action="api-finish"]');
    await page.waitForSelector('[data-api="connected"]');
    expect(await page.$('.api-adds')).toBeNull();
    expect(await page.textContent('[data-field="client-id"]')).toBe('12345');
    expect(await page.textContent('[data-field="requests"]')).toBe('1 / 30');
    expect(await page.textContent('[data-api="connected"]')).toContain('the test keychain');
    await shot('settings-api-connected.png');

    await page.click('[data-action="api-remove"]');
    await page.waitForSelector('dialog[data-dialog="api-remove"]');
    expect(await page.textContent('dialog[data-dialog="api-remove"]')).toContain(
      'Remove the osu! API client from this computer? The online features stop until you connect again. To revoke the secret itself, delete or reset the application on the osu! website.',
    );
    await saveShot(page, 'settings-api-remove-confirm.png');
    // Cancelling keeps the connection.
    await page.click('dialog[data-dialog="api-remove"] [data-action="cancel"]');
    await page.waitForSelector('[data-api="connected"]');
    await page.click('[data-action="api-remove"]');
    await page.click('dialog[data-dialog="api-remove"] [data-action="confirm"]');
    await page.waitForSelector('[data-api="wizard"][data-step="1"]');
    expect(await page.$('[data-api="connected"]')).toBeNull();
    await shot('settings-api-removed.png');
  });

  it('shows the osu! folders, the library and privacy', async () => {
    await openSettings('folders');
    await page.waitForSelector('.settings [data-folder="lazer"]');
    expect(
      await page.$$eval('.settings [data-folder] [data-status]', (items) =>
        items.map((item) => item.textContent),
      ),
    ).toEqual(['Not found', 'Not found']);
    expect(await page.$$eval('.settings [data-action="browse"]', (b) => b.length)).toBe(2);
    // With no folder found, there is no folder to open.
    expect(
      await page.$$eval('.settings [data-folder] [data-action="open-folder"]', (buttons) =>
        buttons.map((button) => (button as HTMLButtonElement).disabled),
      ),
    ).toEqual([true, true]);
    await shot('settings-folders.png');

    await openSettings('library');
    // The tests fix the library's folder (ORD_DATA_DIR): it is shown, opens, but cannot move.
    await page.waitForSelector('[data-setting="library-location"] [data-field="library-facts"]');
    expect(await page.textContent('[data-setting="library-location"] [data-field="path"]')).toBe(
      launched.dataDir,
    );
    expect(await page.isDisabled('[data-action="change-library"]')).toBe(true);
    expect(await page.isDisabled('[data-action="reset-library"]')).toBe(true);
    const before = (await openedFolders()).length;
    await page.click('[data-setting="library-location"] [data-action="open-library-folder"]');
    await expect
      .poll(async () => (await openedFolders()).slice(before))
      .toEqual([launched.dataDir]);
    await page.waitForSelector('[data-setting="disk-usage"] [data-usage="songs"]');
    await shot('settings-library.png');

    await openSettings('privacy');
    expect(await page.textContent('[data-setting="privacy"]')).toContain('No telemetry');
    await shot('settings-privacy.png');
  });

  it('never scrolls sideways at 1280×720 or 1920×1080', async () => {
    for (const size of [
      { width: 1280, height: 720 },
      { width: 1920, height: 1080 },
    ]) {
      await page.setViewportSize(size);
      for (const category of [
        'general',
        'folders',
        'library',
        'api',
        'appearance',
        'playback',
        'video',
        'performance',
        'shortcuts',
        'privacy',
      ]) {
        await openSettings(category);
        const widths = await page.evaluate(() => {
          const content = document.querySelector('.settings__content')!;
          return {
            page: document.documentElement.scrollWidth - document.documentElement.clientWidth,
            content: content.scrollWidth - content.clientWidth,
          };
        });
        expect(widths, `${category} at ${size.width}`).toEqual({ page: 0, content: 0 });
      }
    }
    await page.setViewportSize({ width: 1280, height: 720 });
    await closeSettings();
  });

  it('keeps the name of a setting readable beside a long reason, also in a narrow window', async () => {
    const folder = `/media/${'a_drive_with_a_long_name'.repeat(3)}/replays`;
    await setFake({
      unreadable: `The library folder ${folder} does not answer. Check that the drive is connected.`,
    });
    for (const [size, width] of [
      ['wide', 1280],
      ['narrow', 640],
    ] as const) {
      await page.setViewportSize({ width, height: 720 });
      for (const [category, rows] of [
        ['general', ['version', 'update-check']],
        ['playback', ['skin']],
      ] as const) {
        await openSettings(category);
        for (const row of rows) {
          const where = `[data-setting="${row}"]`;
          await page.waitForSelector(`${where} [data-note="danger"]`);
          const measured = await page.$eval(where, (element) => {
            const name = document.createRange();
            name.selectNodeContents(element.querySelector('.setting__label > span')!);
            const lines = new Set([...name.getClientRects()].map((rect) => Math.round(rect.top)));
            const box = element.getBoundingClientRect();
            const note = element.querySelector('[data-note="danger"]')!;
            const reason = document.createRange();
            reason.selectNodeContents(note);
            const text = reason.getBoundingClientRect();
            const frame = note.getBoundingClientRect();
            return {
              lines: lines.size,
              nameWidth: element.querySelector('.setting__text')!.getBoundingClientRect().width,
              noteInRow: frame.left >= box.left && frame.right <= box.right + 1,
              textInNote: text.right <= frame.right + 1 && text.bottom <= frame.bottom + 1,
            };
          });
          expect(measured, `${row}, ${size}`).toMatchObject({ noteInRow: true, textInNote: true });
          expect(measured.lines, `the lines of the name of ${row}, ${size}`).toBeLessThanOrEqual(2);
          expect(measured.nameWidth, `${row}, ${size}`).toBeGreaterThanOrEqual(120);
        }
        const over = await page.$eval(
          '.settings__content',
          (content) => content.scrollWidth - content.clientWidth,
        );
        expect(over, `${category}, ${size}`).toBe(0);
        await page.locator(`[data-setting="${rows[0]}"]`).scrollIntoViewIfNeeded();
        await shot(`settings-long-reason-${category}-${size}.png`);
      }
    }
    await setFake({ unreadable: null });
    await page.setViewportSize({ width: 1280, height: 720 });
    await closeSettings();
  });

  it('keeps every change after a restart', async () => {
    expect(((await stored()).export as { output: unknown }).output).toEqual({
      folder: '/home/me/Videos/replays',
      fileNameTemplate: '{title}: {bogus} {mods}',
    });
    launched = await launched.restart();
    page = launched.page;
    await page.setViewportSize({ width: 1280, height: 720 });
    await fakeAnswers(launched.app);
    await page.waitForSelector('#beatmap-sets[data-state="ready"]');
    expect(await page.getAttribute('html', 'data-theme')).toBe('b');
    // The studio memory limit is applied from the start, and shown as it was set.
    expect(await page.evaluate(() => window.__ordTestMedia!.memory().limit)).toBe(
      768 * 1024 * 1024,
    );
    await openSettings('performance');
    expect(await page.textContent('[data-select="studio-memory"] .select__btn')).toContain(
      '768 MB',
    );
    // The library picture cache is kept too, and applied from the start.
    expect(await page.textContent('[data-select="library-pictures"] .select__btn')).toContain(
      '64 MB',
    );
    expect(await page.evaluate(() => window.__ordTestMedia!.memory().pictureLimit)).toBe(
      64 * 1024 * 1024,
    );
    await openSettings('video');
    expect(
      await page.getAttribute('[data-segmented="fps"] [data-value="120"]', 'aria-checked'),
    ).toBe('true');
    expect(await page.inputValue('[data-field="file-name"]')).toBe('{title}: {bogus} {mods}');
    await openSettings('playback');
    expect(await page.inputValue('[data-setting-slider="background-dim"]')).toBe('40');
    await openSettings('shortcuts');
    expect(await keyOf('library.search')).toBe('K');
    await closeSettings();
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press('KeyK');
    expect(await page.evaluate(() => document.activeElement?.id)).toBe('library-search');
  });

  it('opens from the player, holding the playback, and gives it back', async () => {
    const archive = path.join(launched.tempDir, 'picked', 'Synthetic Artist - Synthetic Song.osz');
    await mkdir(path.dirname(archive), { recursive: true });
    await writeFile(
      archive,
      makeZip([
        {
          name: 'Synthetic Artist - Synthetic Song (Test Mapper) [Auto Test].osu',
          data: syntheticOsuFile('click.wav'),
        },
        { name: 'click.wav', data: clickTrackWav(60_000), deflate: true },
      ]),
    );
    await answerImportDialog(launched.app, [archive]);
    await page.click('#import-button');
    await page.click('[data-item="import-files"]');
    await page.waitForSelector('#beatmap-sets[data-count="1"]');
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press('Enter');
    await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
    await waitForPlayback(page, (state) => state.playing && state.time > 500);

    await page.click('#player-settings-button');
    await page.waitForSelector('.settings__page[data-category="playback"]');
    const held = await waitForPlayback(page, (state) => !state.playing);
    // Space belongs to the settings now, not to the player.
    await page.keyboard.press('Space');
    await slide('background-dim', 60);
    expect((await stored()).playback).toMatchObject({ backgroundDim: 60 });
    const still = await waitForPlayback(page, (state) => !state.playing);
    expect(still.time).toBeCloseTo(held.time, 0);
    await page.keyboard.press('Escape');
    await page.waitForSelector('.settings', { state: 'detached' });
    // The playback plays on from where it was.
    const resumed = await waitForPlayback(page, (state) => state.playing && state.time > held.time);
    expect(resumed.time).toBeGreaterThan(held.time);
    expect(await page.$('.playback[data-state="ready"]')).not.toBeNull();
    // The player's tooltips name the keys as they are now: rebinding one changes its tooltip.
    await page.click('#player-settings-button');
    await openSettings('shortcuts');
    await rebind('player.toggleHud', 'KeyG');
    await page.waitForFunction(
      () => document.querySelector('[data-shortcut-key="player.toggleHud"]')?.textContent === 'G',
    );
    await page.keyboard.press('Escape');
    await page.waitForSelector('.settings', { state: 'detached' });
    await page.hover('[data-player="hideHud"]');
    await page.waitForSelector('.tooltip.is-open');
    expect(await page.textContent('.tooltip .kbd')).toBe('G');
    await page.keyboard.press('Escape');
    await page.waitForSelector('#beatmap-sets');
  });

  it('logged no console errors', () => {
    expect(launched.consoleErrors).toEqual([]);
  });
});
