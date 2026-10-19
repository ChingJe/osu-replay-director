// End-to-end checks of the built desktop app, driven through Playwright: the
// library screen, the sandbox, ord:// files, IPC validation and importing.
// Run with `npm run test:e2e` (builds first and provides a display on Linux).
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { ConsoleMessage, ElectronApplication, Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeZip } from '../test-support/archives.ts';
import { sampleOsuFile } from '../test-support/osu-file.ts';
import { wavFile } from '../test-support/wav.ts';
import { answerImportDialog, launchApp, screenshotDir } from './launch.ts';
import type { LaunchedApp } from './launch.ts';

const SET_ID = 'e2e set';
const AUDIO_BYTES = 'fake audio bytes for the protocol test';

let launched: LaunchedApp;
let app: ElectronApplication;
let page: Page;
let tempDir: string;
let dataDir: string;
/**
 * True while a test requests ord:// URLs that are meant to fail; Chromium logs
 * every failed load as a console error, and those are expected then.
 */
let expectingFailedLoads = false;

function isExpectedFailure(message: ConsoleMessage): boolean {
  return (
    expectingFailedLoads &&
    message.text().startsWith('Failed to load resource') &&
    /^ord:\/\/(imported|stable)\//.test(message.location().url)
  );
}

beforeAll(async () => {
  launched = await launchApp(async (paths) => {
    // A file inside the library and a "secret" next to it that must stay unreachable.
    await mkdir(path.join(paths.dataDir, 'songs', SET_ID), { recursive: true });
    await writeFile(path.join(paths.dataDir, 'songs', SET_ID, 'Audio.MP3'), AUDIO_BYTES);
    await writeFile(path.join(paths.tempDir, 'secret.txt'), 'secret');
  });
  launched.ignoreConsole = isExpectedFailure;
  ({ app, page, tempDir, dataDir } = launched);
});

afterAll(async () => {
  await launched?.close();
});

describe('desktop app', () => {
  it('shows app.info from the main process', async () => {
    await page.waitForSelector('#app-info[data-state="ready"]');
    expect(await page.textContent('[data-field="platform"]')).toBe(process.platform);
    expect(await page.textContent('[data-field="version"]')).toMatch(/^Version \d+\.\d+\.\d+/);
    expect(await page.textContent('[data-field="dataDir"]')).toBe(dataDir);
  });

  it('lists the (empty) library and the built-in skins, Clean selected', async () => {
    await page.waitForSelector('#beatmap-sets[data-state="ready"]');
    expect(await page.getAttribute('#beatmap-sets', 'data-count')).toBe('0');
    expect(await page.textContent('[data-select="skin"] .val')).toBe('Clean (built-in)');
    const skins = await page.$$eval('[data-select="skin"] [role="option"]', (items) =>
      items.map((item) => item.getAttribute('data-value')),
    );
    expect(skins).toEqual(expect.arrayContaining(['builtin:clean']));
    expect(await page.isDisabled('#play-button')).toBe(true);
  });

  it("turns the keys menu off unless Auto's cursor is natural", async () => {
    const keysButton = '[data-select="keys"] .select__btn';
    const pickCursor = async (style: string): Promise<void> => {
      await page.click('[data-select="cursor"] .select__btn');
      await page.click(`[data-select="cursor"] [role="option"][data-value="${style}"]`);
    };
    expect(await page.isDisabled(keysButton)).toBe(false);
    await pickCursor('lazer');
    expect(await page.isDisabled(keysButton)).toBe(true);
    // The reason shows on hover, and on keyboard focus.
    await page.hover('[data-select="keys"]');
    await page.waitForSelector('.tooltip.is-open', { state: 'visible' });
    expect(await page.textContent('.tooltip.is-open')).toMatch(/natural/);
    await page.mouse.move(0, 0);
    await page.waitForSelector('.tooltip.is-open', { state: 'detached' });
    await page.focus('[data-select="cursor"] .select__btn');
    await page.keyboard.press('Tab');
    expect(await page.evaluate(() => document.activeElement?.getAttribute('data-select'))).toBe(
      'keys',
    );
    await page.waitForSelector('.tooltip.is-open', { state: 'visible' });
    expect(await page.textContent('.tooltip.is-open')).toMatch(/natural/);
    // Screen readers get it too: a disabled button described by the reason.
    const keys = page.getByRole('button', { name: /keys/i, disabled: true });
    expect(await keys.count()).toBe(1);
    expect(await keys.getAttribute('data-select')).toBe('keys');
    const described = await page.evaluate(() => {
      const wrapper = document.querySelector('[data-select="keys"]');
      const id = wrapper?.getAttribute('aria-describedby') ?? '';
      return document.getElementById(id)?.textContent ?? '';
    });
    expect(described).toMatch(/natural/);
    await pickCursor('natural');
    expect(await page.isDisabled(keysButton)).toBe(false);
    expect(await page.getAttribute('[data-select="keys"]', 'data-tip')).toBeNull();
    expect(await page.getAttribute('[data-select="keys"]', 'role')).toBeNull();
    expect(await page.getByRole('button', { name: /keys/i }).count()).toBe(1);
  });

  it('runs the page sandboxed, without Node', async () => {
    const globals = await page.evaluate(() => ({
      require: typeof (window as unknown as { require?: unknown }).require,
      process: typeof (window as unknown as { process?: unknown }).process,
      bridge: Object.keys(window.ord ?? {}).sort(),
    }));
    expect(globals).toEqual({
      require: 'undefined',
      process: 'undefined',
      bridge: ['invoke', 'on', 'pathForFile'],
    });
  });

  it('serves library files over ord://, case-insensitively, with ranges', async () => {
    const result = await page.evaluate(async (setId) => {
      const base = `ord://imported/songs/${encodeURIComponent(setId)}`;
      const full = await fetch(`${base}/audio.mp3`);
      const partial = await fetch(`${base}/Audio.MP3`, { headers: { Range: 'bytes=5-9' } });
      return {
        status: full.status,
        type: full.headers.get('content-type'),
        body: await full.text(),
        partialStatus: partial.status,
        partialBody: await partial.text(),
      };
    }, SET_ID);
    expect(result).toEqual({
      status: 200,
      type: 'audio/mpeg',
      body: AUDIO_BYTES,
      partialStatus: 206,
      partialBody: AUDIO_BYTES.slice(5, 10),
    });
  });

  it('rejects ord:// path traversal', async () => {
    const base = `ord://imported/songs/${encodeURIComponent(SET_ID)}`;
    const urls = [
      `${base}/..%2f..%2f..%2fsecret.txt`,
      `${base}/%2e%2e/%2e%2e/%2e%2e/secret.txt`,
      `${base}/..%5c..%5c..%5csecret.txt`,
      'ord://imported/songs/missing/file.txt',
      // Reserved for the local osu! installations; nothing is served there yet.
      `ord://stable/songs/${encodeURIComponent(SET_ID)}/audio.mp3`,
    ];
    expectingFailedLoads = true;
    const statuses = await page.evaluate(async (list) => {
      const out: Array<{ status: number; body: string }> = [];
      for (const url of list) {
        const response = await fetch(url);
        out.push({ status: response.status, body: await response.text() });
      }
      return out;
    }, urls);
    // Let the console messages of the failed loads arrive before ending the window.
    await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 100)));
    expectingFailedLoads = false;
    for (const { status, body } of statuses) {
      expect([403, 404]).toContain(status);
      expect(body).not.toContain('secret');
      expect(body).not.toContain(tempDir);
    }
  });

  it('rejects unknown IPC channels and malformed requests', async () => {
    const results = await page.evaluate(async () => {
      const invoke = window.ord!.invoke as (channel: string, request: unknown) => Promise<unknown>;
      return [
        await invoke('shell.openPath', {}),
        await invoke('__proto__', {}),
        await invoke('library.beatmapSetManifest', { id: 5 }),
        await invoke('library.import', { paths: 'not-an-array' }),
        await invoke('app.info', { extra: true }),
        await invoke('library.beatmapSetManifest', { id: 'missing' }),
        await invoke('library.beatmapSetManifest', { id: 'imported:missing' }),
      ];
    });
    expect(results).toEqual([
      { ok: false, error: { code: 'BAD_REQUEST', message: 'Unknown channel.' } },
      { ok: false, error: { code: 'BAD_REQUEST', message: 'Unknown channel.' } },
      {
        ok: false,
        error: { code: 'BAD_REQUEST', message: 'Invalid request for library.beatmapSetManifest.' },
      },
      { ok: false, error: { code: 'BAD_REQUEST', message: 'Invalid request for library.import.' } },
      { ok: false, error: { code: 'BAD_REQUEST', message: 'Invalid request for app.info.' } },
      // Ids must name their source.
      {
        ok: false,
        error: { code: 'BAD_REQUEST', message: 'Invalid request for library.beatmapSetManifest.' },
      },
      { ok: false, error: { code: 'NOT_FOUND', message: 'Beatmap set not found.' } },
    ]);
  });

  it('imports the files picked in the import dialog', async () => {
    // Synthetic archives made at test time: a one-difficulty set with silent audio, and a tiny skin.
    const wav = wavFile(5000);
    const set = path.join(tempDir, 'picked', 'E2E Artist - E2E Song.osz');
    const skin = path.join(tempDir, 'picked', 'E2E Skin.osk');
    const broken = path.join(tempDir, 'picked', 'broken.osz');
    await mkdir(path.dirname(set), { recursive: true });
    await writeFile(
      set,
      makeZip([
        {
          name: 'E2E Song/E2E Artist - E2E Song (Mapper) [Easy].osu',
          data: sampleOsuFile({ title: 'E2E Song', audio: 'Audio.wav' }),
        },
        { name: 'E2E Song/audio.WAV', data: wav, deflate: true },
      ]),
    );
    await writeFile(
      skin,
      makeZip([
        { name: 'skin.ini', data: '[General]\nName: E2E Skin\nAuthor: e2e\n' },
        { name: 'cursor.png', data: 'png' },
      ]),
    );
    await writeFile(broken, 'not a zip archive');

    await answerImportDialog(app, [set, skin, broken]);
    await page.evaluate(() => {
      const events: unknown[] = [];
      (window as unknown as { __events: unknown[] }).__events = events;
      window.ord!.on('library.changed', (payload) => events.push(payload));
    });
    await page.click('#import-button');
    await page.waitForSelector('#beatmap-sets[data-count="1"]');
    expect(
      await page.evaluate(() => (window as unknown as { __events: unknown[] }).__events),
    ).toEqual([{ kinds: ['songs', 'skins'] }]);
    const toasts = await page.$$eval('.toast .msg', (items) =>
      items.map((item) => item.textContent ?? ''),
    );
    expect(toasts).toEqual(
      expect.arrayContaining([
        'Imported 1 beatmap set and 1 skin.',
        'broken.osz: The archive is corrupt or cannot be extracted.',
      ]),
    );
    expect(await page.textContent('#beatmap-sets')).toContain('Test Artist - E2E Song');
    const skins = await page.$$eval('[data-select="skin"] [role="option"]', (items) =>
      items.map((item) => item.textContent ?? ''),
    );
    expect(skins).toContain('E2E Skin');
    // The new set's difficulty is selected and can be played.
    expect(await page.getAttribute('[data-difficulty]', 'aria-selected')).toBe('true');
    expect(await page.isEnabled('#play-button')).toBe(true);
  });

  it('serves imported files over ord:// as listed in the manifests', async () => {
    const result = await page.evaluate(async () => {
      const ord = window.ord!;
      const sets = await ord.invoke('library.listBeatmapSets', {});
      const skins = await ord.invoke('library.listSkins', {});
      if (!sets.ok || !skins.ok) throw new Error('listing failed');
      const set = sets.value.find((entry) => entry.title === 'E2E Song')!;
      const difficulty = set.difficulties[0]!;
      const manifest = await ord.invoke('library.beatmapSetManifest', { id: set.id });
      const skin = skins.value.find((entry) => entry.name === 'E2E Skin')!;
      const skinManifest = await ord.invoke('library.skinManifest', { id: skin.id });
      if (!manifest.ok || !skinManifest.ok) throw new Error('manifest failed');
      const folder = encodeURIComponent(set.id.replace(/^imported:/, ''));
      const audio = await fetch(
        `ord://imported/songs/${folder}/${encodeURIComponent(difficulty.audio!)}`,
      );
      const head = new Uint8Array(await audio.arrayBuffer()).slice(0, 4);
      const osu = await fetch(
        `ord://imported/songs/${folder}/${encodeURIComponent(difficulty.filename)}`,
      );
      return {
        setId: set.id,
        skinId: skin.id,
        md5: difficulty.md5,
        audio: difficulty.audio,
        audioFile: manifest.value.files['audio.wav'],
        audioStatus: audio.status,
        audioType: audio.headers.get('content-type'),
        audioHead: String.fromCharCode(...head),
        osuText: (await osu.text()).slice(0, 19),
        skinName: skinManifest.value.ini.general.name,
        skinFiles: Object.keys(skinManifest.value.files).sort(),
      };
    });
    expect(result).toEqual({
      setId: 'imported:E2E Artist - E2E Song',
      skinId: 'imported:E2E Skin',
      md5: expect.stringMatching(/^[0-9a-f]{32}$/),
      audio: 'audio.WAV',
      audioFile: 'audio.WAV',
      audioStatus: 200,
      audioType: 'audio/wav',
      audioHead: 'RIFF',
      osuText: 'osu file format v14',
      skinName: 'E2E Skin',
      skinFiles: ['cursor.png', 'skin.ini'],
    });
  });

  it('refreshes the library screen when anything imports into the library', async () => {
    // An import the screen did not start itself: only the library.changed event tells it.
    const archive = path.join(tempDir, 'direct', 'Second Song.osz');
    await mkdir(path.dirname(archive), { recursive: true });
    await writeFile(
      archive,
      makeZip([{ name: 'second.osu', data: sampleOsuFile({ title: 'Second Song' }) }]),
    );
    const result = await page.evaluate(
      async (paths) => {
        // One listener that stays and one removed at once: only the first hears the import.
        const heard: { kept: unknown[]; removed: unknown[] } = { kept: [], removed: [] };
        window.ord!.on('library.changed', (payload) => heard.kept.push(payload));
        const stop = window.ord!.on('library.changed', (payload) => heard.removed.push(payload));
        stop();
        const imported = await window.ord!.invoke('library.import', { paths });
        // The event may arrive just after the reply.
        for (let i = 0; i < 50 && heard.kept.length === 0; i++) {
          await new Promise((resolve) => setTimeout(resolve, 20));
        }
        return { imported, heard };
      },
      [archive],
    );
    expect(result.imported).toMatchObject({
      ok: true,
      value: [{ ok: true, id: 'imported:Second Song' }],
    });
    expect(result.heard).toEqual({ kept: [{ kinds: ['songs'] }], removed: [] });
    await page.waitForSelector('#beatmap-sets[data-count="2"]');
    expect(await page.textContent('#beatmap-sets')).toContain('Second Song');
  });

  it('rejects subscriptions to unknown events', async () => {
    const message = await page.evaluate(() => {
      const on = window.ord!.on as (event: string, listener: () => void) => () => void;
      try {
        on('shell.openPath', () => {});
        return 'accepted';
      } catch (error) {
        return String(error);
      }
    });
    expect(message).toContain('Unknown event');
  });

  it('saves a screenshot and logged no console errors', async () => {
    await mkdir(screenshotDir, { recursive: true });
    await page.screenshot({ path: path.join(screenshotDir, 'library.png') });
    expect(launched.consoleErrors).toEqual([]);
  });
});
