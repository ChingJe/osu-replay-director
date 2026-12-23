// What the studio says while the osu! website's data is missing or old: the lines of the Inspector,
// the mark in the monitor's header and its explanation, `Retry`, and `Don’t show again`.
import { elementClipsOf } from '@ord/core/edit';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  LEADERBOARD,
  bringWebsiteBack,
  fakeOnlineAnswers,
  onlineAsks,
  takeWebsiteAway,
} from './fake-online.ts';
import { waitForInspector } from './inspector.ts';
import { launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { pausePlayback, waitForPlayback } from './player.ts';
import { savedProjectWhen } from './saved.ts';
import { saveShot as shot } from './shots.ts';
import { clickClip, openSyntheticReplayStudio } from './studio-elements.ts';
import { setInspectorWidth } from './theme-section.ts';
import { untilValue } from './timing.ts';

/** When the expired answers were had, epoch ms: 14 or 15 November 2023, by the time zone. */
const HAD_AT = 1_700_000_000_000;
const NAMES = LEADERBOARD.map(([name]) => name).sort();

const INSPECTOR = '[data-studio="inspector"]';
const MARK = '[data-studio="website-mark"]';
const HEAD = '.studio-monhead';
const DIALOG = '[data-dialog="website-data"]';

const lineOf = (section: string): string => `[data-website="${section}"]`;

/** The website as it is for an application with no credentials, until `setUp`. */
async function notSetUp(launched: LaunchedApp): Promise<void> {
  await launched.app.evaluate(({ ipcMain }) => {
    type Handler = (event: unknown, ...args: unknown[]) => unknown;
    const handlers = (ipcMain as unknown as { _invokeHandlers: Map<string, Handler> })
      ._invokeHandlers;
    const original = handlers.get('ord:invoke')!;
    const state = { connected: false };
    (globalThis as { __ordSetUp?: typeof state }).__ordSetUp = state;
    handlers.set('ord:invoke', async (event, channel, request) => {
      const name = String(channel);
      if (state.connected || !name.startsWith('osuApi.') || name === 'osuApi.pictures') {
        return original(event, channel, request);
      }
      if (name === 'osuApi.status') {
        const value = { state: 'notConfigured', requestsLastMinute: 0, requestsPerMinute: 30 };
        return { ok: true, value: { ...value, clientId: null, keychain: 'test', checkedAt: null } };
      }
      return { ok: false, error: { code: 'API_NOT_CONFIGURED', message: 'no credentials' } };
    });
  });
}

/** Credentials that work are saved, and the application says so. */
async function setUp(launched: LaunchedApp): Promise<void> {
  await launched.app.evaluate(({ BrowserWindow }) => {
    (globalThis as { __ordSetUp?: { connected: boolean } }).__ordSetUp!.connected = true;
    const status = {
      state: 'connected',
      clientId: 1,
      requestsLastMinute: 0,
      requestsPerMinute: 30,
      keychain: 'test',
      checkedAt: 0,
    };
    for (const window of BrowserWindow.getAllWindows()) {
      window.webContents.send('ord:event', 'osuApi.changed', status);
    }
  });
}

async function openStudio(page: Page): Promise<void> {
  await page.keyboard.press('KeyE');
  await page.waitForSelector('.playback[data-studio]');
}

async function selectLeaderboard(page: Page): Promise<void> {
  const { timeline } = (await savedProjectWhen(page, () => true)).project;
  const board = elementClipsOf(timeline).find((clip) => clip.type === 'leaderboard')!;
  await clickClip(page, board.id);
  await waitForInspector(page, [board.id]);
}

async function boardNames(page: Page): Promise<string[]> {
  const now = await waitForPlayback(
    page,
    (state) => state.widgets?.leaderboard?.rows.some((row) => !row.live) === true,
  );
  const rows = now.widgets!.leaderboard!.rows.filter((row) => !row.live);
  return rows.map((row) => row.username).sort();
}

/** The hash of the studio's own picture, once it is the exact one. */
async function pictureOf(page: Page): Promise<string> {
  await page.waitForFunction(() => window.__ordTestPreview?.snapshot().exact === true);
  return (await page.evaluate(() => window.__ordTestPreview!.snapshot().hash))!;
}

const textOf = async (page: Page, selector: string): Promise<string> =>
  (await page.locator(selector).innerText()).replace(/\s+/g, ' ').trim();

/** How far the content of `selector` is wider than its box, px. */
const overflow = (page: Page, selector: string): Promise<number> =>
  page.locator(selector).evaluate((element) => element.scrollWidth - element.clientWidth);

describe('a studio with the osu! API not set up', () => {
  let launched: LaunchedApp;
  let page: Page;

  beforeAll(async () => {
    launched = await launchApp();
    page = launched.page;
    await page.setViewportSize({ width: 1600, height: 900 });
    await fakeOnlineAnswers(launched);
    await notSetUp(launched);
    await openSyntheticReplayStudio(launched);
  }, 240_000);

  afterAll(async () => {
    await launched?.close();
  });

  it('says so in the project’s panel, the leaderboard’s Data and the monitor’s header', async () => {
    await page.waitForSelector(lineOf('project'));
    expect(await textOf(page, lineOf('project'))).toBe(
      'Leaderboards, player and beatmap data come from the osu! website. Set up osu! API…',
    );
    expect(await textOf(page, MARK)).toBe('NO WEBSITE DATA');
    await shot(page, 'website-not-set-up-project');
    await selectLeaderboard(page);
    expect(await textOf(page, lineOf('board'))).toBe(
      'The leaderboard comes from the osu! website. Set up osu! API…',
    );
    await shot(page, 'website-not-set-up-board');
  });

  it('says so in the thumbnail’s Data', async () => {
    await page.click('[data-segmented="studio-workspace"] [data-value="thumbnail"]');
    await page.click('.thumb-insp [data-tab="data"]');
    await page.waitForSelector(`.thumb-insp ${lineOf('player')}`);
    expect(await textOf(page, `.thumb-insp ${lineOf('player')}`)).toBe(
      'Country, ranks and pp come from the osu! website. Set up osu! API…',
    );
    await shot(page, 'website-not-set-up-thumbnail');
    await page.click('[data-segmented="studio-workspace"] [data-value="video"]');
    await page.waitForSelector('.playback[data-workspace="video"]');
  });

  it('keeps the lines and the mark inside a narrow inspector and a narrow header', async () => {
    await setInspectorWidth(page, 248);
    await page.waitForSelector(lineOf('board'));
    expect(await overflow(page, INSPECTOR)).toBeLessThanOrEqual(0);
    await shot(page, 'website-narrow-inspector');
    await page.setViewportSize({ width: 900, height: 700 });
    await untilValue(
      () => page.locator(MARK).getAttribute('data-tip'),
      (tip) => tip === 'NO WEBSITE DATA',
    );
    expect(await overflow(page, HEAD)).toBeLessThanOrEqual(0);
    await shot(page, 'website-narrow-header');
    await page.setViewportSize({ width: 1600, height: 900 });
  });

  it('explains the API from the mark and puts the focus back', async () => {
    await page.focus(MARK);
    await page.keyboard.press('Enter');
    await page.waitForSelector(DIALOG);
    expect(await textOf(page, DIALOG)).toContain('What the osu! API adds');
    // The cards are painted once the fonts are in.
    await page.waitForFunction(() =>
      [
        ...document.querySelectorAll<HTMLCanvasElement>('[data-dialog="website-data"] canvas'),
      ].every((canvas) =>
        canvas
          .getContext('2d')!
          .getImageData(0, 0, canvas.width, canvas.height)
          .data.some((value) => value !== 0),
      ),
    );
    await shot(page, 'website-explanation');
    await page.keyboard.press('Escape');
    await page.waitForSelector(DIALOG, { state: 'detached' });
    expect(await page.evaluate(() => document.activeElement?.getAttribute('data-studio'))).toBe(
      'website-mark',
    );
  });

  it('hides the mark for good, the line staying', async () => {
    await page.focus(MARK);
    await page.keyboard.press('Enter');
    await page.focus(`${DIALOG} [data-website-action="hide"]`);
    await page.keyboard.press('Enter');
    await page.waitForSelector(MARK, { state: 'hidden' });
    expect(
      await page.evaluate(
        () => document.activeElement?.closest('[data-select="monitor-zoom"]') != null,
      ),
    ).toBe(true);
    await page.waitForSelector('.toast >> text=Hidden on this computer.');
    launched = await launched.restart();
    page = launched.page;
    await page.setViewportSize({ width: 1600, height: 900 });
    await fakeOnlineAnswers(launched);
    await notSetUp(launched);
    await page.waitForSelector('#detail [data-replay]');
    await page.click('#detail [data-replay] [data-action="play-replay"]');
    await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
    await pausePlayback(page);
    await openStudio(page);
    await selectLeaderboard(page);
    await page.waitForSelector(lineOf('board'));
    expect(await page.locator(MARK).isHidden()).toBe(true);
  }, 240_000);

  it('asks for the data by itself once the API is set up: the picture has it, the line goes', async () => {
    await page.evaluate(() => window.__ordTestPreview!.seekFrame(300));
    await page.waitForFunction(() => window.__ordTestPreview!.snapshot().time >= 4900);
    const without = await pictureOf(page);
    await page.click(`${lineOf('board')} [data-studio="website-setup"]`);
    await page.waitForSelector('.settings');
    await setUp(launched);
    await page.click('[data-settings="close"]');
    await page.waitForSelector('.settings', { state: 'detached' });
    await page.waitForSelector(lineOf('board'), { state: 'detached' });
    const now = await waitForPlayback(page, (state) => state.leaderboard !== null);
    expect([...now.leaderboard!.players].sort()).toEqual(NAMES);
    await untilValue(
      () => pictureOf(page),
      (picture) => picture !== without,
    );
    expect(await onlineAsks(launched)).toContain('osuApi.leaderboard');
  });

  it('logged no console errors', () => {
    expect(launched.consoleErrors).toEqual([]);
  });
});

describe('a studio with old data of the website while it cannot be reached', () => {
  let launched: LaunchedApp;
  let page: Page;
  const DATE = /1[45] Nov 2023/;

  beforeAll(async () => {
    launched = await launchApp();
    page = launched.page;
    await page.setViewportSize({ width: 1600, height: 900 });
    await fakeOnlineAnswers(launched);
    await openSyntheticReplayStudio(launched);
    await takeWebsiteAway(launched, HAD_AT);
    await page.click('[data-tip="Back to the library"]');
    await page.click('#detail [data-replay] [data-action="play-replay"]');
    await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
    await pausePlayback(page);
    await openStudio(page);
  }, 240_000);

  afterAll(async () => {
    await launched?.close();
  });

  it('names the date in the lines and in the mark, which shows the project’s panel', async () => {
    await selectLeaderboard(page);
    await page.waitForSelector(lineOf('board'));
    expect(await textOf(page, lineOf('board'))).toMatch(
      /^The osu! website cannot be reached\. Showing its data of 1[45] Nov 2023\. Retry$/,
    );
    expect(await textOf(page, MARK)).toMatch(/^WEBSITE DATA OF 1[45] NOV 2023$/i);
    expect(await page.locator(MARK).getAttribute('data-tip')).toMatch(DATE);
    await shot(page, 'website-old-board');
    await page.click(MARK);
    await page.waitForSelector(lineOf('project'));
    await shot(page, 'website-old-project');
  });

  it('asks again on Retry, and the line and the mark go', async () => {
    await bringWebsiteBack(launched);
    const asked = (await onlineAsks(launched)).length;
    await page.click(`${lineOf('project')} [data-studio="website-retry"]`);
    await page.waitForSelector(lineOf('project'), { state: 'detached' });
    await page.waitForSelector(MARK, { state: 'hidden' });
    expect((await onlineAsks(launched)).slice(asked)).toContain('osuApi.leaderboard');
    expect(await boardNames(page)).toEqual(NAMES);
  });

  it('logged no console errors', () => {
    expect(launched.consoleErrors).toEqual([]);
  });
});
