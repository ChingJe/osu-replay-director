// Takes the pictures of the manual site. Every `<Shot name="..." />` of the pages under `site/`
// has one step here that drives the app to what the page's text describes and saves
// `site/public/screenshots/<name>.png`; a name without a step, or a step without a `<Shot>`, fails.
// Runs only when ORD_SITE_SHOTS is set (`npm run site:shots`).
//
// The pictures are public, so nothing of this computer or of any player may be in them: the app
// starts on temporary data folders with no osu! installation. Every picture that shows a beatmap
// shows the real ranked sets of Featured Artists that the site maps manifest names
// (`test-support/site-maps.ts`); the run fails when the manifest or a set is missing, it never
// falls back to made-up beatmaps. The replays are Auto's, made here, under the player name
// "Auto". The osu! API and the update check are the application's only connections of its own;
// both are answered by fakes in the main process, so no request leaves the machine, no real key
// is typed, and the pictures show only a made-up online leaderboard, without avatars.
import { mkdir, readdir, readFile, utimes, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ElectronApplication, Locator, Page } from 'playwright';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { parseBeatmap, processBeatmap } from '../packages/core/src/index.ts';
import type { OsuBeatmap, OsuLeaderboard } from '../packages/core/src/index.ts';
import { md5Hex } from '../test-support/hashes.ts';
import {
  SITE_LEADERBOARD_NAMES,
  siteBeatmap,
  siteLeaderboard,
} from '../test-support/site-leaderboard.ts';
import { checkSiteMapArchives, readArchiveFile, readSiteMaps } from '../test-support/site-maps.ts';
import type { SiteMap, SiteMapChoice, SiteMaps } from '../test-support/site-maps.ts';
import { answerImportDialog, importFiles, launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { waitForStableLayout } from './layout.ts';
import { closeOpenDialogs, PANEL, putRowOnTimeline } from './media-panel.ts';
import { waitForPlayback } from './player.ts';
import { previewHash, waitForPreview } from './preview-rig.ts';
import { waitForInspector } from './inspector.ts';
import { savedClipIdsOfType } from './studio-elements.ts';
import { markAt, rulerBox } from './timeline-parts.ts';
import { ffmpeg } from './test-videos.ts';
import { autoReplayFile } from './synthetic-replay.ts';
import { calendarNow } from './timing.ts';
import { writeResult } from './shots.ts';
import { setStylesOpen } from './style-menu.ts';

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

/** The player name of the replays: Auto's own, not a person's. */
const AUTO_PLAYER = 'Auto';

/**
 * Writes an Auto replay file into `folder` for every difficulty that the manifest gives an Auto
 * replay, and returns the files.
 */
async function writeAutoReplays(sets: readonly SiteMap[], folder: string): Promise<string[]> {
  await mkdir(folder, { recursive: true });
  const files: string[] = [];
  for (const [index, set] of sets.entries()) {
    for (const name of set.autoReplays) {
      const difficulty = set.difficulties.find((candidate) => candidate.name === name)!;
      const bytes = await readArchiveFile(set.archive, difficulty.file);
      const osu = bytes.toString('utf8');
      // The replay names the file by its MD5; a file that does not survive the text round trip
      // would get a replay that matches nothing.
      if (!Buffer.from(osu, 'utf8').equals(bytes)) {
        throw new Error(`${difficulty.file} is not valid UTF-8 text`);
      }
      const beatmap = processBeatmap(parseBeatmap(osu, 'stable'));
      const file = path.join(folder, `auto-${index}-${files.length}.osr`);
      await writeFile(
        file,
        autoReplayFile(osu, {
          playerName: AUTO_PLAYER,
          objects: beatmap.hitObjects.length,
          maxCombo: beatmap.maxCombo,
          timestamp: Date.UTC(2026, 0, 15, 12),
        }),
      );
      files.push(file);
    }
  }
  return files;
}

/** The website's record and leaderboard of the played difficulty, made up around its real facts. */
async function playedOnline(sets: SiteMaps): Promise<FakeOnline> {
  const { set, difficulty } = sets.play;
  const bytes = await readArchiveFile(set.archive, difficulty.file);
  const beatmap = processBeatmap(parseBeatmap(bytes.toString('utf8'), 'stable'));
  const facts = {
    md5: md5Hex(bytes),
    version: difficulty.name,
    title: set.title,
    artist: set.artist,
    creator: set.creator,
    objects: beatmap.hitObjects.length,
    maxCombo: beatmap.maxCombo,
    stars: difficulty.stars,
  };
  const now = calendarNow();
  return { beatmap: siteBeatmap(facts), leaderboard: siteLeaderboard(facts, now), now };
}

/** What the fake website knows: the played beatmap and its leaderboard (see `site-leaderboard.ts`). */
interface FakeOnline {
  beatmap: OsuBeatmap;
  leaderboard: OsuLeaderboard;
  /** When everything was fetched and the connection checked, by the calendar. */
  now: number;
}

/**
 * Answers every `osuApi.*` channel, and the `updates.*` channels, in the main process: a made-up
 * API client that is never connected to a real account and knows one beatmap and its leaderboard
 * of made-up players (no other beatmap, score, player or picture exists for it), and an update
 * check that finds nothing. Through these channels no request goes to osu! or GitHub.
 */
async function fakeApi(app: ElectronApplication, online: FakeOnline): Promise<void> {
  await app.evaluate(({ ipcMain }, known) => {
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
      checkedAt: clientId === null ? null : known.now,
    });
    /** The leaderboard rows with exactly the mods asked for, at most `limit`. */
    const leaderboardFor = (request: { beatmapId: number; mods: string[]; limit: number }) => {
      if (request.beatmapId !== known.leaderboard.beatmapId) return null;
      const wanted = [...request.mods].sort().join();
      const scores = known.leaderboard.scores
        .filter(
          (score) =>
            request.mods.length === 0 ||
            score.mods
              .map((mod) => mod.acronym)
              .sort()
              .join() === wanted,
        )
        .slice(0, request.limit);
      return { ...known.leaderboard, mods: request.mods, scores };
    };
    const answered = (value: unknown) => ({
      ok: true,
      value: { value, fetchedAt: known.now, expired: null },
    });
    handlers.set('ord:invoke', async (event, channel, request) => {
      switch (String(channel)) {
        // The update check is answered with "no update" and never asks GitHub: no banner shows.
        case 'updates.status':
        case 'updates.check':
        case 'updates.dismiss': {
          const real = (await original(event, 'updates.status', {})) as {
            ok: boolean;
            value?: Record<string, unknown>;
          };
          return real.ok
            ? { ok: true, value: { ...real.value, available: null, failed: false } }
            : real;
        }
        case 'osuApi.status':
        case 'osuApi.test':
          return { ok: true, value: status() };
        case 'osuApi.connect':
          clientId = (request as { clientId: number }).clientId;
          return { ok: true, value: status() };
        case 'osuApi.disconnect':
          clientId = null;
          return { ok: true, value: status() };
        case 'osuApi.beatmap':
          return answered(
            (request as { md5: string }).md5 === known.beatmap.md5 ? known.beatmap : null,
          );
        case 'osuApi.cachedBeatmap':
          return {
            ok: true,
            value: (request as { md5: string }).md5 === known.beatmap.md5 ? known.beatmap : null,
          };
        case 'osuApi.cachedLeaderboard':
          return {
            ok: true,
            value: leaderboardFor(request as { beatmapId: number; mods: string[]; limit: number }),
          };
        case 'osuApi.leaderboard': {
          const board = leaderboardFor(
            request as { beatmapId: number; mods: string[]; limit: number },
          );
          return board === null
            ? { ok: false, error: { code: 'NOT_FOUND', message: 'Nothing found.' } }
            : answered(board);
        }
        // No player has a picture: the app draws its letter tiles.
        case 'osuApi.pictures':
          return { ok: true, value: (request as { urls: string[] }).urls.map(() => false) };
        default:
          // Every other data channel is refused; none reaches the real handler.
          if (String(channel).startsWith('osuApi.')) {
            return { ok: false, error: { code: 'NOT_FOUND', message: 'Nothing found.' } };
          }
          return original(event, channel, request);
      }
    });
  }, online);
}

let launched: LaunchedApp;
let page: Page;
let maps: SiteMaps;
/** Where the horizontal version stood when the vertical one was opened, video ms. */
let horizontalAtMs = 0;
const shown = new Set<string>();

/** A rectangle of the page, in CSS pixels. */
interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** The smallest box that holds every one of `boxes`. */
function union(boxes: readonly Box[]): Box {
  const x = Math.min(...boxes.map((box) => box.x));
  const y = Math.min(...boxes.map((box) => box.y));
  return {
    x,
    y,
    width: Math.max(...boxes.map((box) => box.x + box.width)) - x,
    height: Math.max(...boxes.map((box) => box.y + box.height)) - y,
  };
}

/** Where the elements `targets` are on the page, as one box. */
async function boxOf(...targets: Locator[]): Promise<Box> {
  return union(await Promise.all(targets.map(async (target) => (await target.boundingBox())!)));
}

/**
 * Saves a picture of the page as `name`: the whole window, or `clip` (an element, or a box of
 * the page) with a margin.
 */
async function save(
  name: string,
  clip?: { target: Locator | Box; margin?: number } | undefined,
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
    const box = 'boundingBox' in clip.target ? (await clip.target.boundingBox())! : clip.target;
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

/** Waits for `locator` to match, then fails with a clear message unless it matches one element. */
async function exactlyOne(locator: Locator, what: string): Promise<void> {
  await locator.first().waitFor();
  const count = await locator.count();
  if (count !== 1) throw new Error(`Expected one ${what} in the library, found ${count}`);
}

/**
 * Selects `set` in the library and then `difficulty` of it. The list only holds the rows in view,
 * so the search narrows it to the set first, and is cleared again afterwards.
 */
async function selectInLibrary(choice: SiteMapChoice): Promise<void> {
  await page.fill('#library-search', choice.set.title);
  const row = page.locator('#beatmap-sets .library-set').filter({
    has: page.locator('.library-set__title').getByText(choice.set.title, { exact: true }),
  });
  await exactlyOne(row, `set row "${choice.set.title}"`);
  await row.click();
  const difficulty = page.locator('#detail [data-md5]').filter({
    has: page.locator('.difficulty-row__name').getByText(choice.difficulty.name, { exact: true }),
  });
  await exactlyOne(difficulty, `difficulty row "${choice.difficulty.name}"`);
  await difficulty.click();
  await page.fill('#library-search', '');
  await page.waitForSelector(`#beatmap-sets[data-count="${maps.sets.length}"]`);
  // Back in the full list, scrolled to the selected set (a row that is out of view is not drawn).
  const reached = await page.evaluate(async () => {
    const list = document.querySelector<HTMLElement>('#beatmap-sets')!;
    const frames = () =>
      new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
    for (let top = 0; top < list.scrollHeight; top += list.clientHeight / 2) {
      list.scrollTop = top;
      await frames();
      const row = list.querySelector('[data-set-id][aria-selected="true"]');
      if (row !== null) {
        row.scrollIntoView({ block: 'center' });
        return true;
      }
    }
    return false;
  });
  expect(reached).toBe(true);
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
}

/** Opens the version of `shape` from the studio's header (the first time it is made). */
async function openShape(shape: 'horizontal' | 'vertical'): Promise<void> {
  const side = `[data-studio="shape"] [data-shape="${shape}"]`;
  await page.click(side);
  await page.waitForSelector(`${side}[aria-pressed="true"]`, { timeout: 60_000 });
  await page.waitForSelector('[data-studio="shape"]:not([aria-busy])');
  await page.waitForSelector('.playback[data-studio][data-state="ready"]', { timeout: 60_000 });
}

/** Applies the built-in vertical layout preset of `look` and waits until the studio is calm. */
async function applyVertical(look: string): Promise<void> {
  const row = `[data-layout-preset="builtin:${look}-vertical"]`;
  await page.click(row);
  await page.waitForSelector(`${row}[aria-pressed="true"]`);
  await calm();
  await waitForPreview(page, (now) => now.ready && now.exact, 120_000);
}

/** Opens a category of the settings. */
async function openSettings(category: string): Promise<void> {
  await page.click('#settings-button');
  await page.click(`[data-category="${category}"]`);
}

describe.skipIf(!enabled)('the pictures of the manual site', () => {
  const steps: Record<string, () => Promise<void>> = {};

  beforeAll(async () => {
    // Before the app starts: without the real sets there is nothing to take pictures of.
    maps = readSiteMaps();
    await checkSiteMapArchives(maps);
    launched = await launchApp();
    page = launched.page;
    await page.setViewportSize(WINDOW);
    await fakeApi(launched.app, await playedOnline(maps));
  }, 300_000);

  afterEach(async () => {
    await page.mouse.up().catch(() => undefined);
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
    // Before: the wizard's first step; after: the connected state, one above the other in one picture.
    await openSettings('api');
    await page.waitForSelector('[data-api="wizard"][data-step="1"]');
    // The animation stands still, on its second step.
    await page.click('[data-action="key-steps-play"][aria-label="Pause"]');
    await page.click('[data-key-step="2"]');
    const part = async (height: number) => {
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
      const row = page.locator('[data-setting="api"]');
      await row.evaluate((element) => element.scrollIntoView({ block: 'start' }));
      await settle(['.settings']);
      const box = (await row.boundingBox())!;
      const clip = { x: box.x, y: box.y, width: Math.round(box.width), height };
      const png = (await page.screenshot({ clip })).toString('base64');
      return { png, width: clip.width, height };
    };
    const before = await part(460);
    await page.click('[data-action="api-next"]');
    await page.fill('#api-client-id', '12345');
    await page.fill('#api-secret', 'x'.repeat(40));
    await page.click('[data-action="api-next"]');
    await page.waitForSelector('[data-api="wizard"][data-step="3"]');
    await page.click('[data-action="api-connect"]');
    await page.waitForSelector('[data-api="wizard"] [data-note="success"]');
    await page.click('[data-action="api-finish"]');
    await page.waitForSelector('[data-api="connected"]');
    const after = await part(240);
    const images = [
      ['Before connecting', before],
      ['After connecting', after],
    ] as const;
    await page.evaluate((pictures) => {
      const cover = document.createElement('div');
      cover.id = 'site-shots-cover';
      cover.style.cssText =
        'position:fixed;left:0;top:0;z-index:99999;display:flex;flex-direction:column;gap:20px;padding:20px;background:#17181c;color:#cfd2da;font:600 13px sans-serif';
      for (const [label, { png, width, height }] of pictures) {
        const column = document.createElement('div');
        const caption = document.createElement('div');
        caption.textContent = label;
        caption.style.cssText = 'margin-bottom:8px';
        const img = new Image();
        img.src = `data:image/png;base64,${png}`;
        img.style.cssText = `display:block;width:${width}px;height:${height}px;border:1px solid #333`;
        column.append(caption, img);
        cover.append(column);
      }
      document.body.append(cover);
    }, images);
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

  steps['settings-window'] = async () => {
    // The Playback category: it names no folder or account of this computer.
    await openSettings('playback');
    await page.waitForSelector('.settings');
    await settle(['.settings']);
    await save('settings-window');
    await page.keyboard.press('Escape');
    await page.waitForSelector('.settings', { state: 'detached' });
  };

  steps['library-overview'] = async () => {
    const folder = path.join(launched.tempDir, 'picked');
    const replays = await writeAutoReplays(maps.sets, folder);
    const result = await importFiles(page, [...maps.sets.map((set) => set.archive), ...replays]);
    expect(result.ok).toBe(true);
    await page.waitForSelector(`#beatmap-sets[data-count="${maps.sets.length}"]`, {
      timeout: 120_000,
    });
    // The list's header shows a progress while the star ratings of the new sets are computed.
    await page.waitForFunction(() => !document.body.innerText.includes('Computing '), undefined, {
      timeout: 120_000,
    });
    // A set with several difficulties and an Auto replay of the selected one.
    await selectInLibrary(maps.detail);
    await page.waitForSelector('#detail [data-replay]');
    await settle(['#beatmap-sets', '#detail']);
    await save('library-overview');
  };

  steps['playback-overview'] = async () => {
    await selectInLibrary(maps.play);
    await page.waitForSelector('#detail [data-replay] [data-action="play-replay"]');
    await page.click('#detail [data-replay] [data-action="play-replay"]');
    await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
    await waitForPlayback(page, (now) => now.playing);
    await page.keyboard.press('Space');
    await waitForPlayback(page, (now) => !now.playing);
    await page.keyboard.press('Home');
    // Eight seconds in, then a few frames on, to a moment between two hits (a hit makes the
    // combo number pop for a moment).
    for (let i = 0; i < 8; i++) await page.keyboard.press('ArrowRight');
    for (let i = 0; i < 17; i++) await page.keyboard.press('Period');
    await waitForPlayback(
      page,
      ({ widgets }) =>
        widgets?.leaderboard?.rows.some((row) => SITE_LEADERBOARD_NAMES.includes(row.username)) ===
        true,
    );
    await settle(['.playback-stage canvas']);
    await save('playback-overview');
  };

  steps['first-video-edit-button'] = async () => {
    // The bottom-right end of the player's controls, with the button that opens the studio.
    const button = (await page.locator('[data-player="studio"]').boundingBox())!;
    await settle(['[data-player="studio"]']);
    const left = button.x - 30;
    await save('first-video-edit-button', {
      target: { x: left, y: button.y, width: WINDOW.width - left, height: button.height },
      margin: 10,
    });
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

  steps['studio-vertical'] = async () => {
    horizontalAtMs = await page.evaluate(() => window.__ordTestPreview!.time());
    await openShape('vertical');
    await page.click('[data-tab="layouts"]');
    await applyVertical('arc');
    await previewHash(page, 60_000);
    await settle(['.playback-stage .preview-canvas', '[data-studio="timeline"]']);
    await save('studio-vertical');
  };

  steps['layout-presets-vertical'] = async () => {
    // One moment of the video in three looks, side by side with a clear gap between them.
    const frames: string[] = [];
    for (const look of ['arc', 'hairline', 'facet']) {
      await applyVertical(look);
      await previewHash(page, 20_000);
      const url = await page.evaluate(() => window.__ordTestPreview!.png());
      const file = path.join(launched.tempDir, `vertical-${look}.png`);
      await writeFile(file, Buffer.from(url!.split(',')[1]!, 'base64'));
      frames.push(file);
    }
    const small = 'scale=540:960:flags=lanczos,format=rgba';
    const gap = 'pad=570:960:0:0:color=black@0';
    ffmpeg([
      ...frames.flatMap((file) => ['-i', file]),
      '-filter_complex',
      `[0]${small},${gap}[a];[1]${small},${gap}[b];[2]${small}[c];[a][b][c]hstack=3`,
      path.join(outDir, 'layout-presets-vertical.png'),
    ]);
    shown.add('layout-presets-vertical');
    // The next steps go on in the horizontal version, where it was left.
    await openShape('horizontal');
    await page.waitForSelector('[data-layout-preset="builtin:showcase"][aria-pressed="true"]');
    await previewHash(page, horizontalAtMs);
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
      await waitForStableLayout(page, ['[data-studio="timeline"]']);
    }
    await settle(['[data-studio="timeline"]']);
    await save('studio-timeline', { target: page.locator('[data-studio="timeline"]'), margin: 0 });
  };

  steps['style-packs-picker'] = async () => {
    // The player card at the start of the video: a card shows a picture of each style.
    const card = page.locator('[data-lane="cards"] [data-kind="scene"]').first();
    await card.click();
    await waitForInspector(page);
    await setStylesOpen(page, true);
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

  // The task pages: back in the video workspace, with the Showcase layout preset on the project.
  steps['first-video-layouts'] = async () => {
    await page.click('[data-segmented="studio-workspace"] [data-value="video"]');
    await page.waitForSelector('[data-studio="timeline"]');
    await page.click('[data-tab="layouts"]');
    await page.waitForSelector('[data-layout-preset="builtin:showcase"]');
    await calm();
    await settle(['.studio-lib']);
    await save('first-video-layouts', { target: page.locator('.studio-lib'), margin: 0 });
  };

  steps['first-video-in-out'] = async () => {
    await markAt(page, 6000, 'KeyI');
    await markAt(page, 24_000, 'KeyO');
    await page.waitForFunction(() =>
      document.querySelector('[data-studio="io-controls"]')?.textContent?.includes('OUT'),
    );
    await calm();
    await settle(['[data-studio="io-controls"]', '[data-studio="timeline"]']);
    const ruler = await rulerBox(page);
    await save('first-video-in-out', {
      target: union([(await page.locator('[data-studio="io-controls"]').boundingBox())!, ruler]),
      margin: 6,
    });
  };

  steps['first-video-export-range'] = async () => {
    await page.keyboard.press('Control+KeyE');
    await page.waitForSelector('dialog[data-dialog="export"][open]');
    await page.click('[data-segmented="export-range"] [data-value="marks"]');
    await settle(['dialog[data-dialog="export"]']);
    await save('first-video-export-range', {
      target: page.locator('dialog[data-dialog="export"]'),
      margin: 16,
    });
    await page.keyboard.press('Escape');
    await page.waitForSelector('dialog[data-dialog="export"]', { state: 'detached' });
    await page.click('button[aria-label="Clear In and Out"]');
  };

  const saveDialog = 'dialog[data-dialog="layout-preset-save"]';
  steps['layout-presets-save'] = async () => {
    await page.click('[data-studio="save-layout-preset"]');
    await page.waitForSelector(`${saveDialog}[open]`);
    await page.fill('[data-field="layout-preset-name"]', 'My channel look');
    await page.click(`${saveDialog} summary`);
    await settle([saveDialog]);
    await save('layout-presets-save', { target: page.locator(saveDialog), margin: 16 });
    await page.click(`${saveDialog} [data-action="confirm"]`);
    await page.waitForSelector(saveDialog, { state: 'detached' });
    await page.waitForSelector('[data-layout-preset^="layoutPreset:"][aria-pressed="true"]');
    await calm();
  };

  steps['layout-presets-tab'] = async () => {
    await settle(['.studio-lib']);
    await save('layout-presets-tab', { target: page.locator('.studio-lib'), margin: 0 });
  };

  steps['layout-presets-modified'] = async () => {
    // Turning the pp counter off is a change since the layout preset was saved.
    const [pp] = await savedClipIdsOfType(page, 'pp');
    await page.evaluate(
      (id) => window.__ordTestEdit!({ op: 'setEnabled', clips: [id], enabled: false, alone: true }),
      pp!,
    );
    await page.waitForSelector('[data-studio="modified"]');
    await calm();
    await page.evaluate(() => {
      document.querySelector('[data-studio="library"]')!.scrollTop = 0;
    });
    await settle(['.studio-lib']);
    await save('layout-presets-modified', { target: page.locator('.studio-lib'), margin: 0 });
    // Back to the layout preset, so that the pictures after this one show it unchanged.
    await page.evaluate(
      (id) => window.__ordTestEdit!({ op: 'setEnabled', clips: [id], enabled: true, alone: true }),
      pp!,
    );
    await page.waitForSelector('[data-studio="modified"]', { state: 'detached' });
    await calm();
  };

  steps['timeline-razor'] = async () => {
    await page.click('[data-studio="razor-tool"]');
    await page.waitForSelector('[data-studio="razor-tool"][aria-pressed="true"]');
    await settle(['[data-studio="timeline"]']);
    await save('timeline-razor', {
      target: await boxOf(page.locator('.studio-tl__tools'), page.locator('[data-lane="cards"]')),
      margin: 6,
    });
    await page.click('[data-studio="select-tool"]');
  };

  steps['timeline-clip-menu'] = async () => {
    const clip = page.locator('.tl-clip[data-kind="playfield"]').first();
    await clip.click({ button: 'right' });
    await page.waitForSelector('[role="menu"] [data-item="ripple"]');
    await settle(['[role="menu"]']);
    // Without the last 20 pixels of the time line: its status line still names the last edit.
    const shown = await boxOf(
      page.locator('[data-studio="timeline"]'),
      page.locator('[role="menu"]'),
    );
    await save('timeline-clip-menu', {
      target: { ...shown, height: shown.height - 20 },
      margin: 0,
    });
    await page.keyboard.press('Escape');
    await page.waitForSelector('[role="menu"]', { state: 'detached' });
  };

  steps['timeline-transitions'] = async () => {
    await page.click('button[data-tab="transitions"]');
    const row = page.locator('[data-transition-row="crossDissolve"]');
    await row.waitFor();
    // The time line scrolled to its top, where the Cards lane is.
    await page.evaluate(() => {
      document.querySelector('[data-studio="timeline-scroll"]')!.scrollTop = 0;
    });
    await page.evaluate(
      () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
    );
    const from = (await row.boundingBox())!;
    const lane = (await page.locator('.tl-lane[data-lane="cards"]').boundingBox())!;
    const scroll = (await page.locator('[data-studio="timeline-scroll"]').boundingBox())!;
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(scroll.x + scroll.width / 2, lane.y + lane.height / 2, { steps: 12 });
    await page.waitForSelector('.tl-zone');
    // Onto the first place it can go.
    const zone = (await page.locator('.tl-zone').first().boundingBox())!;
    await page.mouse.move(zone.x + zone.width / 2, zone.y + zone.height / 2, { steps: 6 });
    await page.mouse.up();
    await page.waitForSelector('.tl-transition');
    await calm();
    await settle(['[data-studio="timeline"]']);
    await save('timeline-transitions');
  };

  // The made-up video of the Media pictures: a test pattern with two sound tracks.
  const recording = (): string => path.join(launched.tempDir, 'screen-recording.mp4');

  steps['media-import-panel'] = async () => {
    ffmpeg([
      '-f',
      'lavfi',
      '-i',
      'testsrc2=size=640x360:rate=10:duration=4',
      '-f',
      'lavfi',
      '-i',
      'sine=frequency=440:sample_rate=48000:duration=4',
      '-f',
      'lavfi',
      '-i',
      'sine=frequency=660:sample_rate=48000:duration=4',
      '-map',
      '0:v',
      '-map',
      '1:a',
      '-map',
      '2:a',
      '-c:v',
      'libx264',
      '-pix_fmt',
      'yuv420p',
      '-c:a',
      'aac',
      '-metadata:s:a:0',
      'title=Desktop sound',
      '-metadata:s:a:1',
      'title=Microphone',
      recording(),
    ]);
    // A file written a moment ago counts as still being recorded, which blocks linking it.
    const past = new Date(calendarNow() - 3_600_000);
    await utimes(recording(), past, past);
    await page.click('[data-tab="media"]');
    await answerImportDialog(launched.app, [recording()]);
    await page.click('[data-media-add="file"]');
    await page.waitForSelector(`${PANEL} [data-action="confirm"]`);
    // The path of this computer's temporary folder is replaced by one that names nothing real.
    await page.evaluate(() => {
      const path = document.querySelector('.ip-head__path');
      if (path !== null) path.textContent = '/home/demo/Videos/screen-recording.mp4';
    });
    await settle([PANEL]);
    await save('media-import-panel', { target: page.locator(PANEL), margin: 16 });
    await page.click(`${PANEL} [data-action="confirm"]:not([disabled])`);
    await page.waitForSelector(PANEL, { state: 'detached' });
    await page.waitForSelector('[data-media]');
  };

  steps['media-tab'] = async () => {
    await calm();
    await settle(['.studio-lib']);
    await save('media-tab', { target: page.locator('.studio-lib'), margin: 0 });
  };

  steps['media-row-menu'] = async () => {
    const row = page.locator('[data-media]', { hasText: 'screen-recording' }).first();
    await row.hover();
    await row.locator('[data-media-menu]').click();
    await page.waitForSelector('[role="menu"]');
    await save('media-row-menu', {
      target: await boxOf(row, page.locator('[role="menu"]')),
      margin: 10,
    });
    await page.keyboard.press('Escape');
    await page.waitForSelector('[role="menu"]', { state: 'detached' });
  };

  /** The video clip just placed: the selected clip of an element, whatever track it is on. */
  const placed = (): Locator => page.locator('.tl-clip[data-kind="element"][aria-selected="true"]');

  steps['media-on-timeline'] = async () => {
    // Close the groups of tracks, so that the new clip and its sound show together.
    for (let tries = 0; tries < 4; tries++) {
      const pressed = await page.evaluate(() => {
        const button = document.querySelector<HTMLElement>(
          '[data-act="collapse"][aria-label^="Collapse"]',
        );
        button?.click();
        return button !== null;
      });
      if (!pressed) break;
      await waitForStableLayout(page, ['[data-studio="timeline"]']);
    }
    // Lower tracks, so that the video's sound tracks fit under it.
    await page.click('button[aria-label="More tools"]');
    await page.click('[role="menu"] [data-item="track-height"]');
    const ruler = await rulerBox(page);
    await page.mouse.click(ruler.x + 2, ruler.y + ruler.height / 2);
    await putRowOnTimeline(page, 'screen-recording');
    await placed().first().waitFor();
    await calm();
    await page.evaluate(() => {
      document.querySelector('[data-studio="timeline-scroll"]')!.scrollTop = 0;
    });
    await settle(['[data-studio="timeline"]']);
    await save('media-on-timeline', {
      target: page.locator('[data-studio="timeline"]'),
      margin: 0,
    });
  };

  steps['timeline-speed'] = async () => {
    await placed().first().click({ button: 'right' });
    await page.click('[role="menu"] [data-item="speed"]');
    await page.waitForSelector('dialog[data-dialog="clip-speed"][open]');
    // Half as fast: the duration follows the speed.
    await page.fill('dialog[data-dialog="clip-speed"] [data-field="Speed"]', '50');
    await page.keyboard.press('Tab');
    await settle(['dialog[data-dialog="clip-speed"]']);
    await save('timeline-speed', {
      target: page.locator('dialog[data-dialog="clip-speed"]'),
      margin: 16,
    });
    await page.keyboard.press('Escape');
  };

  // The steps run in the order they are written above: each leaves the app where the next begins.
  for (const name of Object.keys(steps)) {
    it(`takes ${name}`, async () => {
      try {
        await steps[name]!();
      } catch (error) {
        // What the page looked like when the step failed, to see why.
        await page
          .screenshot()
          .then((png) => writeResult(`site-shots-${name}-failed.png`, png))
          .catch(() => undefined);
        throw error;
      }
      expect(shown.has(name)).toBe(true);
    });
  }
});
