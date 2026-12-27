// The app as the pictures and the video of the manual site are taken from it: started on temporary
// data folders, with the real sets of the site maps manifest and a made-up website behind the API.
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { CDPSession, ElectronApplication, Locator, Page } from 'playwright';
import { expect } from 'vitest';
import { parseBeatmap, processBeatmap, readOsrHeader } from '../packages/core/src/index.ts';
import type { OsuBeatmap, OsuLeaderboard, OsuUser } from '../packages/core/src/index.ts';
import { API_SAMPLE } from '../packages/web/src/ui/api-sample.ts';
import { md5Hex } from '../test-support/hashes.ts';
import { siteBeatmap, siteLeaderboard } from '../test-support/site-leaderboard.ts';
import { checkSiteMapArchives, readArchiveFile, readSiteMaps } from '../test-support/site-maps.ts';
import type { SiteMapChoice, SiteMaps } from '../test-support/site-maps.ts';
import { fakeImageHost } from './fake-online.ts';
import { launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { waitForStableLayout } from './layout.ts';
import { pausePlayback } from './player.ts';
import { waitForPreview } from './preview-rig.ts';
import { calendarNow } from './timing.ts';

export const enabled =
  process.env.ORD_SITE_SHOTS !== undefined && process.env.ORD_SITE_SHOTS !== '';

export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const siteDir = path.join(root, 'site');
export const outDir = path.join(siteDir, 'public', 'screenshots');
/** Where the pictures are taken into; what the site serves is made from them. */
export const originalsDir = path.join(siteDir, 'originals');

/** The window every picture is taken in, CSS pixels. */
export const WINDOW = { width: 1600, height: 1000 };

/** Where the picture of the player is, on the image host. */
const PLAYER_PICTURE = 'https://a.ppy.sh/0?1.jpeg';

/** The website's profile of the player: the numbers the app itself shows as its sample. */
const PLAYER: OsuUser = {
  ...API_SAMPLE.player.online!,
  // An export refuses the sample's id 0.
  userId: 4_200_000_001,
  avatarUrl: PLAYER_PICTURE,
};

/** Refuses a replay of anyone but the player who agreed to be shown. */
export async function checkReplays(files: readonly string[]): Promise<void> {
  for (const file of files) {
    const { playerName } = readOsrHeader(await readFile(file));
    if (playerName !== PLAYER.username) {
      throw new Error(`${path.basename(file)} was played by someone the pictures may not show`);
    }
  }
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
  return {
    beatmap: siteBeatmap(facts),
    leaderboard: siteLeaderboard(facts, now),
    player: PLAYER,
    now,
  };
}

/** What the fake website knows: the played beatmap and its leaderboard (see `site-leaderboard.ts`). */
interface FakeOnline {
  beatmap: OsuBeatmap;
  leaderboard: OsuLeaderboard;
  player: OsuUser;
  /** When everything was fetched and the connection checked, by the calendar. */
  now: number;
}

/**
 * Answers every `osuApi.*` channel, and the `updates.*` channels, in the main process: a made-up
 * API client that is never connected to a real account and knows one player, one beatmap and its
 * leaderboard (no other beatmap, score or player exists for it), and an update check that finds
 * nothing. Through these channels no request goes to osu! or GitHub.
 */
async function fakeApi(
  app: ElectronApplication,
  online: FakeOnline,
  connected: boolean,
): Promise<void> {
  await app.evaluate(
    ({ ipcMain }, { known, clientIdAtStart }) => {
      type Handler = (event: unknown, ...args: unknown[]) => unknown;
      const handlers = (ipcMain as unknown as { _invokeHandlers: Map<string, Handler> })
        ._invokeHandlers;
      const original = handlers.get('ord:invoke')!;
      let clientId: number | null = clientIdAtStart;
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
              value: leaderboardFor(
                request as { beatmapId: number; mods: string[]; limit: number },
              ),
            };
          case 'osuApi.leaderboard': {
            const board = leaderboardFor(
              request as { beatmapId: number; mods: string[]; limit: number },
            );
            return board === null
              ? { ok: false, error: { code: 'NOT_FOUND', message: 'Nothing found.' } }
              : answered(board);
          }
          case 'osuApi.user':
            return (request as { username?: string }).username === known.player.username
              ? answered(known.player)
              : { ok: false, error: { code: 'NOT_FOUND', message: 'Nothing found.' } };
          // Downloaded as usual, from the fake image host.
          case 'osuApi.pictures':
            return original(event, channel, request);
          default:
            // Every other data channel is refused; none reaches the real handler.
            if (String(channel).startsWith('osuApi.')) {
              return { ok: false, error: { code: 'NOT_FOUND', message: 'Nothing found.' } };
            }
            return original(event, channel, request);
        }
      });
    },
    { known: online, clientIdAtStart: connected ? 12_345 : null },
  );
}

export let launched: LaunchedApp;
export let page: Page;
export let maps: SiteMaps;
let session: CDPSession;

/**
 * The part `clip` of the window, in CSS pixels, as a PNG at the density of the app, in base64.
 * Playwright's own screenshot would scale it back to one pixel for each CSS pixel.
 */
export async function captureData(clip: {
  x: number;
  y: number;
  width: number;
  height: number;
}): Promise<string> {
  const { data } = await session.send('Page.captureScreenshot', {
    format: 'png',
    clip: { ...clip, scale: 1 },
  });
  return data;
}

/**
 * Starts the app for the pictures; `connected` as after the API key was entered in the settings,
 * `density` the device pixels of one CSS pixel.
 */
export async function launchSiteApp({
  connected,
  density = 1,
}: {
  connected: boolean;
  density?: number;
}): Promise<void> {
  // Before the app starts: without the real sets there is nothing to take pictures of.
  maps = readSiteMaps();
  await checkSiteMapArchives(maps);
  launched = await launchApp();
  page = launched.page;
  await page.setViewportSize(WINDOW);
  // Playwright's emulation of the size sets the density back to 1, whatever the switch says.
  session = await page.context().newCDPSession(page);
  await session.send('Emulation.setDeviceMetricsOverride', {
    ...WINDOW,
    deviceScaleFactor: density,
    mobile: false,
  });
  expect(await page.evaluate(() => devicePixelRatio)).toBe(density);
  await fakeApi(launched.app, await playedOnline(maps), connected);
  await fakeImageHost(launched, { [PLAYER_PICTURE]: await readFile(maps.playerPicture) });
}

/** Lets the pointer rest where it cannot light anything up, and the page settle. */
export async function settle(selectors: readonly string[]): Promise<void> {
  await page.mouse.move(WINDOW.width - 2, WINDOW.height - 2);
  await waitForStableLayout(page, selectors);
}

/**
 * Waits until the studio is calm: no toast, no tip left from a click (the button that was
 * pressed keeps the focus, and with it its tip), and no save under way.
 */
export async function calm(): Promise<void> {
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
export async function selectInLibrary(choice: SiteMapChoice): Promise<void> {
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

/** A moment with a full screen of elements, video ms. */
export const momentMs = () => maps.playMomentMs - 20_000;

export async function studioIsReady(): Promise<void> {
  await page.waitForSelector('.playback[data-studio][data-state="ready"]', { timeout: 60_000 });
  await waitForPreview(page, (now) => now.ready, 120_000);
}

/** Opens in the studio the replay of the played difficulty that the player screen did not. */
export async function openSecondReplay(): Promise<void> {
  await page.click('[data-tab="beatmaps"]');
  await selectInLibrary(maps.play);
  await page.click('#detail [data-replay] >> nth=1 >> [data-action="play-replay"]');
  await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
  await pausePlayback(page);
  await page.keyboard.press('KeyE');
  await studioIsReady();
}

/** Opens a category of the settings. */
export async function openSettings(category: string): Promise<void> {
  await page.click('#settings-button');
  await page.click(`[data-category="${category}"]`);
}

/**
 * Sets the background dim of the manual's pictures and of the vertical videos in the settings,
 * open on Playback, and closes them. A project keeps the dim it was made with.
 */
export async function darkenBackgroundAndClose(): Promise<void> {
  await page.fill('[data-setting-slider="background-dim"]', '90');
  await page.keyboard.press('Escape');
  await page.waitForSelector('.settings', { state: 'detached' });
}

export async function openShape(shape: 'horizontal' | 'vertical'): Promise<void> {
  const side = `[data-studio="shape"] [data-shape="${shape}"]`;
  await page.click(side);
  await page.waitForSelector(`${side}[aria-pressed="true"]`, { timeout: 60_000 });
  await page.waitForSelector('[data-studio="shape"]:not([aria-busy])');
  await page.waitForSelector('.playback[data-studio][data-state="ready"]', { timeout: 60_000 });
  await waitForPreview(page, (now) => now.ready);
}

export async function applyVertical(look: string): Promise<void> {
  const row = `[data-layout-preset="builtin:${look}-vertical"]`;
  await page.click(row);
  await page.waitForSelector(`${row}[aria-pressed="true"]`);
  await calm();
  await waitForPreview(page, (now) => now.ready && now.exact, 120_000);
}

/** Applies a built-in layout to the horizontal version. */
export async function applyLook(look: string): Promise<void> {
  const row = `[data-layout-preset="builtin:${look}"]`;
  await page.click('[data-tab="layouts"]');
  await page.click(row);
  await page.waitForSelector(`${row}[aria-pressed="true"]`);
  await calm();
  await waitForPreview(page, (now) => now.ready && now.exact, 120_000);
}

/** The frame on show as a PNG file. */
export async function framePng(): Promise<string> {
  const url = await page.evaluate(() => window.__ordTestPreview!.png());
  const file = path.join(launched.tempDir, 'frame.png');
  await writeFile(file, Buffer.from(url!.split(',')[1]!, 'base64'));
  return file;
}
