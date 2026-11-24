// Takes the pictures of the manual site. Every `<Shot name="..." />` of the pages under `site/`
// has one step here that drives the app to what the page's text describes and saves
// `site/public/screenshots/<name>.png`; a name without a step, or a step without a `<Shot>`, fails.
// Runs only when ORD_SITE_SHOTS is set (`npm run site:shots`).
//
// The pictures are public, so nothing of this computer or of anyone else may be in them: the app
// starts on temporary data folders with no osu! installation, and the beatmaps, their pictures
// and sounds, the replay and the player's name are all made up here (a title, an artist, a
// difficulty name and a player that name nothing real). The osu! API is answered by a fake: no
// request leaves the machine and no real key is typed.
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ElectronApplication, Locator, Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeZip } from '../test-support/archives.ts';
import { osuFile } from '../test-support/osu-file.ts';
import { makeFakeLibrary } from './fake-library.ts';
import { importFiles, launchApp, sleep } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { waitForStableLayout } from './layout.ts';
import { waitForPlayback } from './player.ts';
import { selectClip } from './studio-elements.ts';
import { autoReplayFile } from './synthetic-replay.ts';
import { clickTrackWav } from './synthetic-map.ts';

const enabled = process.env.ORD_SITE_SHOTS !== undefined && process.env.ORD_SITE_SHOTS !== '';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const siteDir = path.join(root, 'site');
const outDir = path.join(siteDir, 'public', 'screenshots');

/** The window every picture is taken in (CSS pixels; the pictures are at 1×). */
const WINDOW = { width: 1600, height: 900 };

/** The names of the `<Shot>` tags of the pages of the site. */
async function shotNames(): Promise<string[]> {
  const names: string[] = [];
  const files = await readdir(siteDir, { recursive: true, encoding: 'utf8' });
  for (const file of files) {
    const parts = file.split(path.sep);
    if (!file.endsWith('.md') || ['.vitepress', 'node_modules', 'public'].includes(parts[0]!))
      continue;
    const text = await readFile(path.join(siteDir, file), 'utf8');
    for (const tag of text.match(/<Shot\b[^>]*>/g) ?? []) {
      const name = /\sname\s*=\s*"([^"]*)"/.exec(tag)?.[1];
      if (name !== undefined) names.push(name);
    }
  }
  return names;
}

/** The made-up song of the pictures: about 45 seconds of circles and sliders, a break, a spinner. */
function showcaseMap(): { osu: string; objects: number; combo: number } {
  const hitObjects: string[] = [];
  let objects = 0;
  let combo = 0;
  const point = (k: number): { x: number; y: number } => ({
    x: Math.round(256 + 190 * Math.sin(k * 0.7)),
    y: Math.round(192 + 120 * Math.sin(k * 0.45 + 1)),
  });
  let k = 0;
  for (let time = 1000; time <= 45_000; time += 500, k++) {
    // A break, then a spinner in front of it.
    if (time >= 26_000 && time < 29_500) continue;
    if (time === 24_000) {
      hitObjects.push('256,192,24000,12,0,25500,0:0:0:0:');
      objects++;
      combo++;
      time += 1000;
      continue;
    }
    const { x, y } = point(k);
    const newCombo = k % 4 === 0 ? 4 : 0;
    if (k % 7 === 6) {
      const toX = x < 256 ? x + 140 : x - 140;
      hitObjects.push(`${x},${y},${time},${2 | newCombo},0,L|${toX}:${y},1,140`);
      combo += 2;
      time += 500;
    } else {
      hitObjects.push(`${x},${y},${time},${1 | newCombo},0,0:0:0:0:`);
      combo++;
    }
    objects++;
  }
  const osu = osuFile({
    general: { AudioFilename: 'song.wav', AudioLeadIn: 0, Mode: 0, PreviewTime: 1000 },
    metadata: {
      Title: 'Example Song',
      Artist: 'Example Artist',
      Creator: 'Demo Mapper',
      Version: 'Normal',
    },
    difficulty: { HPDrainRate: 4, CircleSize: 4, OverallDifficulty: 6, ApproachRate: 8 },
    events: ['2,26000,29500'],
    timingPoints: ['0,500,4,1,0,70,1,0'],
    hitObjects,
  });
  return { osu, objects, combo };
}

/** Answers the osu! API channels in the main process with a made-up, unconnected API client. */
async function fakeApi(app: ElectronApplication): Promise<void> {
  await app.evaluate(({ ipcMain }) => {
    type Handler = (event: unknown, ...args: unknown[]) => unknown;
    const handlers = (ipcMain as unknown as { _invokeHandlers: Map<string, Handler> })
      ._invokeHandlers;
    const original = handlers.get('ord:invoke')!;
    let clientId: number | null = null;
    const status = () => ({
      state: clientId === null ? 'notConfigured' : 'connected',
      clientId,
      requestsLastMinute: clientId === null ? 0 : 3,
      requestsPerMinute: 30,
      keychain: 'the system keychain',
      checkedAt: clientId === null ? null : Date.now(),
    });
    handlers.set('ord:invoke', (event, channel, request) => {
      switch (String(channel)) {
        case 'osuApi.status':
        case 'osuApi.test':
          return { ok: true, value: status() };
        case 'osuApi.connect':
          clientId = (request as { clientId: number }).clientId;
          return { ok: true, value: status() };
        default:
          return original(event, channel, request);
      }
    });
  });
}

let launched: LaunchedApp;
let page: Page;
const shown = new Set<string>();

/** Saves a picture of the page (or of `clip`, a part of it with a margin) as `name`. */
async function save(
  name: string,
  clip?: { target: Locator; margin?: number } | undefined,
): Promise<void> {
  await mkdir(outDir, { recursive: true });
  const file = path.join(outDir, `${name}.png`);
  if (clip === undefined) {
    await page.screenshot({ path: file });
  } else {
    const box = (await clip.target.boundingBox())!;
    const margin = clip.margin ?? 12;
    const x = Math.max(0, Math.floor(box.x - margin));
    const y = Math.max(0, Math.floor(box.y - margin));
    await page.screenshot({
      path: file,
      clip: {
        x,
        y,
        width: Math.min(WINDOW.width - x, Math.ceil(box.width + 2 * margin)),
        height: Math.min(WINDOW.height - y, Math.ceil(box.height + 2 * margin)),
      },
    });
  }
  shown.add(name);
}

/** Lets the pointer rest where it cannot light anything up, and the page settle. */
async function settle(selectors: readonly string[]): Promise<void> {
  await page.mouse.move(WINDOW.width - 2, WINDOW.height - 2);
  await waitForStableLayout(page, selectors);
  await sleep(300);
}

/** Opens a category of the settings. */
async function openSettings(category: string): Promise<void> {
  await page.click('#settings-button');
  await page.click(`[data-category="${category}"]`);
}

describe.skipIf(!enabled)('the pictures of the manual site', () => {
  const map = showcaseMap();
  const steps: Record<string, () => Promise<void>> = {};

  beforeAll(async () => {
    launched = await launchApp();
    page = launched.page;
    await page.setViewportSize(WINDOW);
    await fakeApi(launched.app);
  }, 300_000);

  afterAll(async () => {
    await launched?.close();
  });

  it('has a step for every <Shot> and a <Shot> for every step', async () => {
    const names = (await shotNames()).sort();
    expect(names).toEqual([...new Set(names)]);
    expect(Object.keys(steps).sort()).toEqual(names);
  });

  // Page order of the app: the welcome (nothing imported yet), the settings, the library, the
  // player, then the studio (one map, played by Auto), the dialog and the thumbnail.
  steps['getting-started-welcome'] = async () => {
    await page.waitForSelector('#onboarding');
    await settle(['#onboarding']);
    await save('getting-started-welcome');
  };

  steps['getting-started-api'] = async () => {
    // Before: the wizard's first step; after: the connected state, side by side in one picture.
    await openSettings('api');
    await page.waitForSelector('[data-api="wizard"][data-step="1"]');
    await settle(['.settings']);
    const content = page.locator('.settings');
    const before = await content.screenshot();
    await page.click('[data-action="api-next"]');
    await page.fill('#api-client-id', '12345');
    await page.fill('#api-secret', 'x'.repeat(40));
    await page.click('[data-action="api-next"]');
    await page.waitForSelector('[data-api="wizard"][data-step="3"]');
    await page.click('[data-action="api-connect"]');
    await page.waitForSelector('[data-api="connected"]');
    await settle(['.settings']);
    const after = await content.screenshot();
    const urls = [before, after].map((png) => `data:image/png;base64,${png.toString('base64')}`);
    await page.evaluate((images) => {
      const cover = document.createElement('div');
      cover.id = 'site-shots-cover';
      cover.style.cssText =
        'position:fixed;inset:0;z-index:99999;display:flex;gap:16px;padding:16px;background:#202020;align-items:flex-start';
      for (const src of images) {
        const img = new Image();
        img.src = src;
        img.style.cssText = 'flex:1 1 0;min-width:0;width:50%;height:auto';
        cover.append(img);
      }
      document.body.append(cover);
    }, urls);
    await page.evaluate(async () => {
      await Promise.all(
        [...document.querySelectorAll<HTMLImageElement>('#site-shots-cover img')].map((img) =>
          img.decode(),
        ),
      );
    });
    await save('getting-started-api');
    await page.evaluate(() => document.getElementById('site-shots-cover')?.remove());
    await page.keyboard.press('Escape');
    await page.waitForSelector('.settings', { state: 'detached' });
  };

  steps['library-overview'] = async () => {
    const folder = path.join(launched.tempDir, 'picked');
    const library = await makeFakeLibrary(folder, 24);
    const showcase = path.join(folder, 'Example Artist - Example Song.osz');
    await writeFile(
      showcase,
      makeZip([
        { name: 'Example Artist - Example Song (Demo Mapper) [Normal].osu', data: map.osu },
        { name: 'song.wav', data: clickTrackWav(48_000), deflate: true },
      ]),
    );
    const replay = path.join(folder, 'demo.osr');
    await writeFile(
      replay,
      autoReplayFile(map.osu, {
        playerName: 'Demo Player',
        objects: map.objects,
        maxCombo: map.combo,
        timestamp: Date.UTC(2026, 0, 15, 12),
      }),
    );
    const result = await importFiles(page, [
      ...library.sets.map((set) => set.archive),
      showcase,
      ...library.replays,
      replay,
    ]);
    expect(result.ok).toBe(true);
    await page.waitForSelector('#beatmap-sets[data-count="25"]', { timeout: 60_000 });
    // The second set of the list has several difficulties and replays.
    const first = page.locator('#beatmap-sets [data-set-id]').nth(3);
    await first.click();
    await page.waitForSelector('#detail [data-md5]');
    await settle(['#beatmap-sets', '#detail']);
    await save('library-overview');
  };

  steps['player-overview'] = async () => {
    await page.fill('#search', 'Example Song').catch(() => undefined);
    await page.locator('#beatmap-sets [data-set-id]').first().click();
    await page.waitForSelector('#detail [data-replay] [data-action="play-replay"]');
    await page.click('#detail [data-replay] [data-action="play-replay"]');
    await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
    await waitForPlayback(page, (now) => now.playing);
    await page.keyboard.press('Space');
    await waitForPlayback(page, (now) => !now.playing);
    await page.keyboard.press('Home');
    // Into the first slider part of the play, where several objects are on the screen.
    for (let i = 0; i < 8; i++) await page.keyboard.press('ArrowRight');
    await settle(['.playback-stage .preview-canvas']);
    await save('player-overview');
  };

  steps['studio-overview'] = async () => {
    await page.keyboard.press('KeyE');
    await page.waitForSelector('.playback[data-studio]');
    await page.waitForSelector('.playback-stage .preview-canvas', { state: 'attached' });
    await settle(['.playback-stage .preview-canvas', '[data-studio="timeline"]']);
    await save('studio-overview');
  };

  steps['studio-select-element'] = async () => {
    await page.locator('[data-lane="cards"] [data-kind="scene"]').first().click();
    await selectClip(
      page,
      (await page
        .locator('[data-lane="cards"] [data-kind="scene"]')
        .first()
        .getAttribute('data-clip'))!,
    );
    await settle(['.playback-stage .preview-canvas']);
    await save('studio-select-element');
  };

  steps['studio-timeline'] = async () => {
    await settle(['[data-studio="timeline"]']);
    await save('studio-timeline', { target: page.locator('[data-studio="timeline"]'), margin: 8 });
  };

  steps['style-packs-picker'] = async () => {
    await page.waitForSelector('[data-studio="style-picker"] [data-style]');
    await settle(['[data-studio="style-picker"]']);
    await save('style-packs-picker', {
      target: page.locator('[data-studio="style-picker"]'),
      margin: 16,
    });
  };

  steps['export-dialog'] = async () => {
    await page.keyboard.press('Control+KeyE');
    await page.waitForSelector('dialog[data-dialog="export"][open]');
    await settle(['dialog[data-dialog="export"]']);
    await save('export-dialog', {
      target: page.locator('dialog[data-dialog="export"]'),
      margin: 16,
    });
    await page.keyboard.press('Escape');
    await page.waitForSelector('dialog[data-dialog="export"]', { state: 'detached' });
  };

  steps['export-thumbnail'] = async () => {
    await page.click('[data-segmented="studio-workspace"] [data-value="thumbnail"]');
    await page.waitForSelector('.playback[data-workspace="thumbnail"] [data-thumb="canvas"]');
    await settle(['[data-thumb="canvas"]']);
    await save('export-thumbnail');
  };

  // The steps run in the order they are written above: each leaves the app where the next begins.
  for (const name of Object.keys(steps)) {
    it(`takes ${name}`, async () => {
      await steps[name]!();
      expect(shown.has(name)).toBe(true);
    });
  }
});
