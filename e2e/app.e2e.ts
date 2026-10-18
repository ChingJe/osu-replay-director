// End-to-end checks of the built desktop app, driven through Playwright.
// Run with `npm run test:e2e` (builds first and provides a display on Linux).
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { _electron as electron } from 'playwright';
import type { ConsoleMessage, ElectronApplication, Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeOsuFile, makeSilentWav, makeZip } from '../test-support/archives.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const desktopDir = path.join(root, 'packages', 'desktop');
const screenshotDir = path.join(root, 'test-results', 'e2e');

const SET_ID = 'e2e set';
const AUDIO_BYTES = 'fake audio bytes for the protocol test';

let tempDir: string;
let dataDir: string;
let app: ElectronApplication;
let page: Page;
const consoleErrors: string[] = [];
/**
 * True while a test requests ord:// URLs that are meant to fail; Chromium logs
 * every failed load as a console error, and those are expected then.
 */
let expectingFailedLoads = false;

function isExpectedFailure(message: ConsoleMessage): boolean {
  return (
    expectingFailedLoads &&
    message.text().startsWith('Failed to load resource') &&
    message.location().url.startsWith('ord://library/')
  );
}

beforeAll(async () => {
  tempDir = await mkdtemp(path.join(os.tmpdir(), 'ord-e2e-'));
  dataDir = path.join(tempDir, 'library');
  // A file inside the library and a "secret" next to it that must stay unreachable.
  await mkdir(path.join(dataDir, 'songs', SET_ID), { recursive: true });
  await writeFile(path.join(dataDir, 'songs', SET_ID, 'Audio.MP3'), AUDIO_BYTES);
  await writeFile(path.join(tempDir, 'secret.txt'), 'secret');

  const executablePath = createRequire(path.join(desktopDir, 'package.json'))('electron') as string;
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (value !== undefined && key !== 'ORD_DEV_SERVER_URL' && key !== 'ELECTRON_RUN_AS_NODE')
      env[key] = value;
  }
  env.ORD_DATA_DIR = dataDir;
  env.ORD_USER_DATA_DIR = path.join(tempDir, 'user-data');

  // Test machines (CI, WSL, virtual machines) often have no usable GPU; recent
  // Chromium versions only fall back to software WebGL when asked to.
  app = await electron.launch({
    executablePath,
    args: ['--enable-unsafe-swiftshader', desktopDir],
    env,
    cwd: root,
  });
  page = await app.firstWindow();
  page.on('console', (message) => {
    if (message.type() === 'error' && !isExpectedFailure(message))
      consoleErrors.push(message.text());
  });
  page.on('pageerror', (error) => consoleErrors.push(`pageerror: ${error.message}`));
  await page.waitForLoadState('domcontentloaded');
});

afterAll(async () => {
  await app?.close();
  await rm(tempDir, { recursive: true, force: true });
});

describe('desktop app', () => {
  it('shows app.info from the main process', async () => {
    await page.waitForSelector('#app-info[data-state="ready"]');
    expect(await page.textContent('[data-field="platform"]')).toBe(process.platform);
    expect(await page.textContent('[data-field="version"]')).toMatch(/^\d+\.\d+\.\d+/);
    expect(await page.textContent('[data-field="dataDir"]')).toBe(dataDir);
  });

  it('lists the (empty) library', async () => {
    await page.waitForSelector('#beatmap-sets[data-state="ready"]');
    await page.waitForSelector('#skins[data-state="ready"]');
    expect(await page.getAttribute('#beatmap-sets', 'data-count')).toBe('0');
  });

  it('draws with PixiJS on WebGL', async () => {
    await page.waitForSelector('#pixi:not([data-state="loading"])', {
      state: 'attached',
      timeout: 30_000,
    });
    expect(await page.textContent('#error')).toBe('');
    expect(await page.getAttribute('#pixi', 'data-state')).toBe('ready');
    expect(await page.getAttribute('#pixi', 'data-renderer')).toBe('webgl');
    const pixel = (await page.getAttribute('#pixi', 'data-center-pixel'))?.split(',').map(Number);
    // The circle is 0xff66aa; allow for colour management and blending.
    expect(pixel).toHaveLength(4);
    const [r = 0, g = 0, b = 0] = pixel ?? [];
    expect(Math.abs(r - 0xff)).toBeLessThanOrEqual(8);
    expect(Math.abs(g - 0x66)).toBeLessThanOrEqual(8);
    expect(Math.abs(b - 0xaa)).toBeLessThanOrEqual(8);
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
      bridge: ['invoke', 'pathForFile'],
    });
  });

  it('serves library files over ord://, case-insensitively, with ranges', async () => {
    const result = await page.evaluate(async (setId) => {
      const base = `ord://library/songs/${encodeURIComponent(setId)}`;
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
    const base = `ord://library/songs/${encodeURIComponent(SET_ID)}`;
    const urls = [
      `${base}/..%2f..%2f..%2fsecret.txt`,
      `${base}/%2e%2e/%2e%2e/%2e%2e/secret.txt`,
      `${base}/..%5c..%5c..%5csecret.txt`,
      'ord://library/songs/missing/file.txt',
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
      { ok: false, error: { code: 'NOT_FOUND', message: 'Beatmap set not found.' } },
    ]);
  });

  it('imports the files picked in the import dialog', async () => {
    // Synthetic archives made at test time: a one-difficulty set with silent audio, and a tiny skin.
    const wav = makeSilentWav(5000);
    const set = path.join(tempDir, 'picked', 'E2E Artist - E2E Song.osz');
    const skin = path.join(tempDir, 'picked', 'E2E Skin.osk');
    const broken = path.join(tempDir, 'picked', 'broken.osz');
    await mkdir(path.dirname(set), { recursive: true });
    await writeFile(
      set,
      makeZip([
        {
          name: 'E2E Song/E2E Artist - E2E Song (Mapper) [Easy].osu',
          data: makeOsuFile({ title: 'E2E Song', audio: 'Audio.wav' }),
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

    // Replace the native dialog, which automated tests cannot operate.
    await app.evaluate(
      ({ dialog }, files) => {
        dialog.showOpenDialog = (async () => ({
          canceled: false,
          filePaths: files,
        })) as typeof dialog.showOpenDialog;
      },
      [set, skin, broken],
    );
    await page.click('#import-button');
    await page.waitForSelector('#import-results[data-state="ready"]');
    const results = await page.$$eval('#import-results li', (items) =>
      items.map((item) => item.textContent ?? ''),
    );
    expect(results).toEqual([
      `${set}: imported beatmapset E2E Artist - E2E Song`,
      `${skin}: imported skin E2E Skin`,
      `${broken}: The archive is corrupt or cannot be extracted.`,
    ]);

    await page.waitForSelector('#beatmap-sets[data-count="1"]');
    expect(await page.textContent('#beatmap-sets')).toContain(
      'Test Artist - E2E Song (Test Mapper) · 1 difficulties',
    );
    expect(await page.textContent('#skins')).toContain('E2E Skin by e2e');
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
      const audio = await fetch(
        `ord://library/songs/${encodeURIComponent(set.id)}/${encodeURIComponent(difficulty.audio!)}`,
      );
      const head = new Uint8Array(await audio.arrayBuffer()).slice(0, 4);
      const osu = await fetch(
        `ord://library/songs/${encodeURIComponent(set.id)}/${encodeURIComponent(difficulty.filename)}`,
      );
      return {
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

  it('saves a screenshot and logged no console errors', async () => {
    await mkdir(screenshotDir, { recursive: true });
    await page.screenshot({ path: path.join(screenshotDir, 'app.png') });
    expect(consoleErrors).toEqual([]);
    expect(await page.isHidden('#error')).toBe(true);
  });
});
