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
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { makeZip } from '../test-support/archives.ts';
import { osuFile } from '../test-support/osu-file.ts';
import { makeFakeLibrary } from './fake-library.ts';
import { importFiles, launchApp, sleep } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { waitForStableLayout } from './layout.ts';
import { closeOpenDialogs } from './media-panel.ts';
import { waitForPlayback } from './player.ts';
import { waitForInspector } from './inspector.ts';
import { autoReplayFile } from './synthetic-replay.ts';
import { clickTrackWav } from './synthetic-map.ts';

const enabled = process.env.ORD_SITE_SHOTS !== undefined && process.env.ORD_SITE_SHOTS !== '';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const siteDir = path.join(root, 'site');
const outDir = path.join(siteDir, 'public', 'screenshots');

/** The window every picture is taken in (CSS pixels; the pictures are at 1×). */
const WINDOW = { width: 1600, height: 1000 };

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
      if (name === undefined) continue;
      // The name becomes a file name under `site/public/screenshots`: never a path.
      if (path.basename(name) !== name || !/^[a-z0-9][a-z0-9-]*$/.test(name)) {
        throw new Error(`<Shot name="${name}"> in ${file} is not a plain file name`);
      }
      names.push(name);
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
    // Without the footer of the library screen, which names the folder of this computer's library.
    const version = page.locator('span[data-field="version"]');
    const footer = (await version.isVisible()) ? await version.locator('..').boundingBox() : null;
    await page.screenshot({
      path: file,
      clip: { x: 0, y: 0, width: WINDOW.width, height: footer?.y ?? WINDOW.height },
    });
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

/**
 * Waits until the studio is calm: no toast, no tip left from a click (the button that was
 * pressed keeps the focus, and with it its tip), and no save under way.
 */
async function calm(): Promise<void> {
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.waitForSelector('.toast', { state: 'detached', timeout: 20_000 });
  await page.waitForFunction(() => !document.body.innerText.includes('Saving…'), undefined, {
    timeout: 20_000,
  });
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

  afterEach(async () => {
    // A step that failed must not leave a dialog or the settings over the next one.
    await closeOpenDialogs(page).catch(() => undefined);
    if (await page.isVisible('.settings').catch(() => false)) await page.keyboard.press('Escape');
  });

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
    const part = async (): Promise<Buffer> => {
      const box = (await page.locator('.settings__content').boundingBox())!;
      return page.screenshot({
        clip: { x: box.x, y: box.y, width: 720, height: 320 },
      });
    };
    const before = await part();
    await page.click('[data-action="api-next"]');
    await page.fill('#api-client-id', '12345');
    await page.fill('#api-secret', 'x'.repeat(40));
    await page.click('[data-action="api-next"]');
    await page.waitForSelector('[data-api="wizard"][data-step="3"]');
    await page.click('[data-action="api-connect"]');
    await page.waitForSelector('[data-api="wizard"] [data-note="success"]');
    await page.click('[data-action="api-finish"]');
    await page.waitForSelector('[data-api="connected"]');
    await settle(['.settings']);
    const after = await part();
    const images = [
      ['Before connecting', before],
      ['After connecting', after],
    ] as const;
    await page.evaluate(
      (pictures) => {
        const cover = document.createElement('div');
        cover.id = 'site-shots-cover';
        cover.style.cssText =
          'position:fixed;left:0;top:0;z-index:99999;display:flex;gap:20px;padding:20px;background:#17181c;color:#cfd2da;font:600 13px sans-serif';
        for (const [label, data] of pictures) {
          const column = document.createElement('div');
          const caption = document.createElement('div');
          caption.textContent = label;
          caption.style.cssText = 'margin-bottom:8px';
          const img = new Image();
          img.src = `data:image/png;base64,${data}`;
          img.style.cssText = 'display:block;width:720px;height:320px;border:1px solid #333';
          column.append(caption, img);
          cover.append(column);
        }
        document.body.append(cover);
      },
      images.map(([label, png]) => [label, png.toString('base64')] as const),
    );
    await page.evaluate(async () => {
      await Promise.all(
        [...document.querySelectorAll<HTMLImageElement>('#site-shots-cover img')].map((img) =>
          img.decode(),
        ),
      );
    });
    await save('getting-started-api', { target: page.locator('#site-shots-cover'), margin: 0 });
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
    await page.locator('#beatmap-sets [data-set-id]', { hasText: 'Dawn Echo 3' }).click();
    await page.locator('#detail [data-md5]', { hasText: 'Insane' }).click();
    await page.waitForSelector('#detail [data-replay]');
    await settle(['#beatmap-sets', '#detail']);
    await save('library-overview');
  };

  steps['player-overview'] = async () => {
    await page.locator('#beatmap-sets [data-set-id]', { hasText: 'Example Song' }).click();
    await page.waitForSelector('#detail [data-replay] [data-action="play-replay"]');
    await page.click('#detail [data-replay] [data-action="play-replay"]');
    await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
    await waitForPlayback(page, (now) => now.playing);
    await page.keyboard.press('Space');
    await waitForPlayback(page, (now) => !now.playing);
    await page.keyboard.press('Home');
    // Seven seconds in, then a few frames on, to a moment between two hits (a hit makes the
    // combo number pop for a moment).
    for (let i = 0; i < 8; i++) await page.keyboard.press('ArrowRight');
    for (let i = 0; i < 17; i++) await page.keyboard.press('Period');
    await settle(['.playback-stage canvas']);
    await save('player-overview');
  };

  steps['studio-overview'] = async () => {
    await page.keyboard.press('KeyE');
    await page.waitForSelector('.playback[data-studio]');
    await page.waitForSelector('.playback-stage .preview-canvas', { state: 'attached' });
    // The picture of the Showcase layout preset: more elements than the default has.
    await page.click('[data-tab="layouts"]');
    await page.click('[data-layout-preset="builtin:showcase"]');
    await page.waitForSelector('[data-layout-preset="builtin:showcase"][aria-pressed="true"]');
    await calm();
    await settle(['.playback-stage .preview-canvas', '[data-studio="timeline"]']);
    await save('studio-overview');
  };

  steps['studio-select-element'] = async () => {
    // The strain graph of the Showcase layout, at the left of the picture.
    const box = (await page.locator('.playback-stage .preview-canvas').boundingBox())!;
    await page.mouse.click(box.x + box.width * 0.098, box.y + box.height * 0.267);
    await page.waitForSelector('[data-studio="selection"]:not([hidden])');
    await waitForInspector(page);
    // The inspector's heading names the clip that the click selected.
    expect(
      await page.locator('[data-studio="inspector"] .studio-insp__name').first().innerText(),
    ).toBe('Strain graph');
    await calm();
    await settle(['.playback-stage .preview-canvas']);
    await save('studio-select-element');
  };

  steps['studio-timeline'] = async () => {
    await page.keyboard.press('Control+Shift+KeyA');
    // Opens the groups of tracks, one at a time: the timeline draws its rows again as one opens.
    for (let tries = 0; tries < 4; tries++) {
      const pressed = await page.evaluate(() => {
        const button = document.querySelector<HTMLElement>(
          '[data-act="collapse"][aria-label^="Expand"]',
        );
        button?.click();
        return button !== null;
      });
      if (!pressed) break;
      await sleep(300);
    }
    await settle(['[data-studio="timeline"]']);
    await save('studio-timeline', { target: page.locator('[data-studio="timeline"]'), margin: 0 });
  };

  steps['style-packs-picker'] = async () => {
    // The player card at the start of the video: a card shows a picture of each style.
    const card = page.locator('[data-lane="cards"] [data-kind="scene"]').first();
    await card.click();
    await waitForInspector(page);
    await page.waitForSelector('[data-studio="style-picker"] [data-style]');
    await settle(['[data-studio="style-picker"]']);
    await save('style-packs-picker', {
      target: page.locator('[data-studio="inspector"]'),
      margin: 0,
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
      try {
        await steps[name]!();
      } catch (error) {
        // What the page looked like when the step failed, to see why.
        await page
          .screenshot({
            path: path.join(root, 'test-results', 'e2e', `site-shots-${name}-failed.png`),
          })
          .catch(() => undefined);
        throw error;
      }
      expect(shown.has(name)).toBe(true);
    });
  }
});
