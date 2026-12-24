// End-to-end check of filling in a player looked up before. On a synthetic map played by Auto with
// no osu! API set up: the empty list, the list of what the API cache holds, the search, filling a
// card (values and pictures, no request sent, one undo), the thumbnail, and that neither the list
// nor the rows overflow the narrowest inspector. On a replay whose own player has badges and months
// on a made-up website: a player who has none leaves the card none, and the list stays open under
// presses elsewhere until something else is selected or the studio is left.
import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { OsuUser } from '@ord/core';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { solidPng } from '../test-support/images.ts';
import { fakeImageHost, fakeOnlineAnswers, onlineAsks } from './fake-online.ts';
import { launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { lastSavedProject } from './saved.ts';
import { saveShot } from './shots.ts';
import { waitForPlayback } from './player.ts';
import { clickClip, openAutoStudio, openSyntheticReplayStudio } from './studio-elements.ts';
import { setInspectorWidth } from './theme-section.ts';
import { selectClipAndShow } from './timeline-parts.ts';
import { calendarNow, untilValue } from './timing.ts';

/** The smallest width the inspector can be dragged to. */
const NARROWEST = 248;
const DEFAULT_WIDTH = 300;
const DAY = 24 * 3600_000;

const NIGHTOWL = 'Invented Nightowl';
const LONG_NAME = 'An Invented Player Of Long Name';
const AVATAR = 'https://a.ppy.sh/11?1700000000.png';
const COVER = 'https://assets.ppy.sh/user-cover-presets/1/invented.png';
const BADGE = 'https://assets.ppy.sh/profile-badges/invented.png';

let launched: LaunchedApp;
let page: Page;

const sha256 = (data: string | Uint8Array): string =>
  createHash('sha256').update(data).digest('hex');

function user(userId: number, username: string, patch: Partial<OsuUser> = {}): OsuUser {
  return {
    userId,
    username,
    countryCode: 'NO',
    avatarUrl: null,
    globalRank: 1234,
    countryRank: 56,
    pp: 4321,
    accuracy: 0.9876,
    playCount: 12_345,
    playTimeSeconds: 678 * 3600,
    level: 100.5,
    badges: 0,
    badgeList: [],
    coverUrl: null,
    countryName: 'Norway',
    monthlyPlayCounts: [],
    fetchedAt: 0,
    ...patch,
  };
}

const apiCache = (): string => path.join(launched.tempDir, 'cache', 'osu-api');

/** Writes the answer `key` into the API cache, as a look-up `age` ms ago would have. */
async function entry(key: string, value: unknown, age: number): Promise<void> {
  const storedAt = calendarNow() - age;
  await mkdir(apiCache(), { recursive: true });
  await writeFile(
    path.join(apiCache(), sha256(key)),
    JSON.stringify({ version: 1, key, storedAt, value }),
  );
}

/** Writes what earlier look-ups would have left in the API cache. */
async function keepEarlierLookUps(): Promise<void> {
  const cache = apiCache();
  await mkdir(path.join(cache, 'pictures'), { recursive: true });
  const picture = async (url: string, colour: [number, number, number, number]): Promise<void> => {
    const bytes = solidPng(64, 64, colour);
    await writeFile(path.join(cache, 'pictures', `${sha256(bytes)}.png`), bytes);
    await entry(`picture:${url}`, { sha256: sha256(bytes), type: 'png' }, DAY);
  };
  await picture(AVATAR, [255, 0, 255, 255]);
  await picture(COVER, [0, 160, 160, 255]);
  await picture(BADGE, [255, 200, 0, 255]);
  const nightowl = user(11, NIGHTOWL, {
    avatarUrl: AVATAR,
    coverUrl: COVER,
    badges: 1,
    badgeList: [{ imageUrl: BADGE, description: 'Invented cup' }],
    monthlyPlayCounts: [
      { month: '2025-11', count: 40 },
      { month: '2025-12', count: 90 },
    ],
  });
  await entry('user:id:11', nightowl, 2 * DAY);
  await entry('user:id:12', user(12, LONG_NAME, { globalRank: 98_765_432 }), 30 * DAY);
  await entry('user:id:13', user(13, 'Invented Third', { countryCode: null }), 400 * DAY);
}

/** Records every request for the website's addresses in the main process, and answers none. */
async function watchRequests(): Promise<() => Promise<string[]>> {
  await launched.app.evaluate(({ net }) => {
    const asked: string[] = [];
    (globalThis as { __ordWebsiteRequests?: string[] }).__ordWebsiteRequests = asked;
    const original = net.fetch.bind(net);
    const watched: typeof net.fetch = async (input, init) => {
      const address = typeof input === 'string' ? input : input.url;
      if (!/^https:\/\/([\w-]+\.)?ppy\.sh\//.test(address)) return original(input, init);
      asked.push(address);
      return new Response(null, { status: 404 });
    };
    Object.defineProperty(net, 'fetch', { value: watched, configurable: true, writable: true });
  });
  return () =>
    launched.app.evaluate(() => [
      ...((globalThis as { __ordWebsiteRequests?: string[] }).__ordWebsiteRequests ?? []),
    ]);
}

let requests: () => Promise<string[]>;

const inspector = '[data-studio="inspector"]';
const button = `${inspector} [data-studio="player-fill"]`;
const list = '.player-fill';
const row = '.player-fill__row';

/** What of the inspector is wider than it. */
function overflow(): Promise<{ scroll: number; over: string[] }> {
  return page.$eval(inspector, (node) => {
    const edge = node.getBoundingClientRect().left + node.clientLeft + node.clientWidth;
    return {
      scroll: node.scrollWidth - node.clientWidth,
      over: [...node.querySelectorAll('.player-fill, .player-fill *, [data-studio="player"] *')]
        .filter((child) => child.getBoundingClientRect().right > edge + 0.5)
        .map((child) => child.className.toString()),
    };
  });
}

async function playerOfCard(): Promise<unknown> {
  const timeline = (await lastSavedProject(page))!.project.timeline;
  const clip = timeline.video
    .flatMap((track) => track.clips)
    .find((candidate) => candidate.id === 'player-card');
  return clip?.kind === 'scene' ? clip.player : undefined;
}

describe('filling in a player looked up before', () => {
  beforeAll(async () => {
    launched = await launchApp();
    page = launched.page;
    requests = await watchRequests();
    await openAutoStudio(launched);
    await clickClip(page, 'player-card');
    await page.waitForSelector(button);
  }, 300_000);

  afterAll(async () => {
    await launched?.close();
  });

  it('says when nobody was looked up, at both widths', async () => {
    for (const width of [DEFAULT_WIDTH, NARROWEST]) {
      await setInspectorWidth(page, width);
      await saveShot(page.locator(inspector), `player-fill-closed-${width}`);
      await page.click(button);
      await page.waitForSelector(`${list} .player-fill__none`);
      expect(await page.textContent(`${list} .player-fill__none`)).toBe(
        'No player has been looked up on this computer yet.',
      );
      expect(await overflow()).toEqual({ scroll: 0, over: [] });
      await saveShot(page.locator(inspector), `player-fill-nobody-${width}`);
      await page.keyboard.press('Escape');
      await page.waitForSelector(list, { state: 'detached' });
    }
  });

  it('lists what the cache holds, the most recent first, and finds by name', async () => {
    await keepEarlierLookUps();
    for (const width of [DEFAULT_WIDTH, NARROWEST]) {
      await setInspectorWidth(page, width);
      await page.click(button);
      await page.waitForSelector(row);
      expect(await page.locator(`${list} .player-fill__name`).allTextContents()).toEqual([
        NIGHTOWL,
        LONG_NAME,
        'Invented Third',
      ]);
      // The picture is read from the cache of pictures: it has loaded.
      await page.waitForFunction(
        () => (document.querySelector<HTMLImageElement>('.player-fill img')?.naturalWidth ?? 0) > 0,
      );
      expect(await overflow()).toEqual({ scroll: 0, over: [] });
      await saveShot(page.locator(inspector), `player-fill-list-${width}`);
      await page.fill('.player-fill__find', 'nobody at all');
      await page.waitForSelector(`${list} .player-fill__none`);
      expect(await page.textContent(`${list} .player-fill__none`)).toBe('No player by that name.');
      await saveShot(page.locator(inspector), `player-fill-no-match-${width}`);
      await page.fill('.player-fill__find', 'long');
      await untilValue(
        () => page.locator(row).count(),
        (count) => count === 1,
      );
      await page.keyboard.press('Escape');
      await page.waitForSelector(list, { state: 'detached' });
      expect(await page.evaluate(() => document.activeElement?.getAttribute('data-studio'))).toBe(
        'player-fill',
      );
    }
  });

  it('fills the card with a copy in one step, sending no request', async () => {
    const before = await playerOfCard();
    await page.click(button);
    await page.click(`${row} >> text=${NIGHTOWL}`);
    const player = await untilValue(
      playerOfCard,
      (value) => (value as { name?: string } | undefined)?.name === NIGHTOWL,
    );
    expect(player).toMatchObject({
      name: NIGHTOWL,
      country: 'NO',
      globalRank: 1234,
      countryRank: 56,
      pp: 4321,
      playTime: 678,
      avatar: { asset: { type: 'png' } },
      cover: { asset: { type: 'png' } },
      badges: { added: [{ label: 'Invented cup' }] },
      monthly: { '2025-11': 40, '2025-12': 90 },
    });
    await page.waitForSelector(`text=Filled in ${NIGHTOWL}. Undo takes it back in one step.`);
    await saveShot(page, 'player-fill-filled');
    expect(await overflow()).toEqual({ scroll: 0, over: [] });
    await page.keyboard.press('Control+KeyZ');
    await untilValue(playerOfCard, (value) => JSON.stringify(value) === JSON.stringify(before));
    expect(await requests()).toEqual([]);
  });

  it('fills the thumbnail’s name, picture and country, in its own step', async () => {
    await setInspectorWidth(page, DEFAULT_WIDTH);
    await page.click('[data-segmented="studio-workspace"] [data-value="thumbnail"]');
    await page.waitForSelector('.playback[data-workspace="thumbnail"] .thumb-props');
    await page.click('.thumb-insp [data-tab="data"]');
    await page.click('.thumb-insp [data-thumb="player-fill"]');
    await page.waitForSelector(row);
    await saveShot(page.locator('.thumb-insp'), 'player-fill-thumbnail-list');
    await page.click(`${row} >> text=${NIGHTOWL}`);
    const design = async () =>
      (await lastSavedProject(page))!.project.thumbnail as {
        fields: Record<string, unknown>;
        player?: { country?: string; avatar?: { asset: unknown } };
      };
    const filled = await untilValue(design, (value) => value.player?.country === 'NO');
    expect(filled.fields.player).toEqual({ kind: 'manual', value: NIGHTOWL });
    expect(filled.fields.rank).toBeUndefined();
    expect(filled.player?.avatar?.asset).toMatchObject({ type: 'png' });
    await page.click('[data-thumb="undo"]');
    await untilValue(design, (value) => value.player === undefined);
    expect(await requests()).toEqual([]);
  });
});

describe('filling in over a replay whose own player has badges and months', () => {
  const NEWCOMER = 'Invented Newcomer';
  const OWN_BADGES = ['Fake Badge A', 'Fake Badge B'];
  const OWN_MONTHS = [
    ['2026-09', 120],
    ['2026-10', 340],
  ] as const;
  const badgeAt = (index: number): string =>
    `https://assets.ppy.sh/profile-badges/fake-${index}.png`;
  const badgeCells = `${inspector} [data-studio="player-badges"] .player-badge`;

  async function showPlayerCard(): Promise<void> {
    await selectClipAndShow(page, '[data-clip="player-card"]');
    await page.waitForSelector('[data-studio="monitor"][data-scene="Player card"]');
  }

  /** The monitor's picture hash once it is exact. */
  async function cardPicture(): Promise<string> {
    await page.waitForFunction(
      () => window.__ordTestPreview?.snapshot().exact === true,
      undefined,
      {
        timeout: 30_000,
      },
    );
    return (await page.evaluate(() => window.__ordTestPreview!.snapshot().hash))!;
  }

  async function expectNoBadgesNorMonths(): Promise<void> {
    await untilValue(
      () => page.textContent(`${inspector} [data-prop="player:badges"] .player-badges__count`),
      (count) => count === 'None',
    );
    expect(await page.locator(badgeCells).count()).toBe(0);
    const cells = await page
      .locator(`${inspector} [data-studio="player-months"] input`)
      .evaluateAll((inputs) =>
        (inputs as HTMLInputElement[]).map((input) => [input.value, input.placeholder]),
      );
    expect(cells).toEqual(Array.from({ length: 12 }, () => ['', '—']));
  }

  async function openReplayAgain(): Promise<void> {
    await page.click('[data-tip="Back to the library"]');
    await page.click('#beatmap-sets [data-set-id]');
    await page.click('#detail [data-replay] [data-action="play-replay"]');
    await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
    await waitForPlayback(page, (now) => now.playing);
    await page.keyboard.press('Space');
    await waitForPlayback(page, (now) => !now.playing);
    await page.keyboard.press('KeyE');
    await page.waitForSelector('.playback[data-studio]');
  }

  beforeAll(async () => {
    launched = await launchApp();
    page = launched.page;
    await fakeImageHost(launched, {
      [badgeAt(0)]: solidPng(64, 32, [255, 0, 0, 255]),
      [badgeAt(1)]: solidPng(64, 32, [0, 255, 0, 255]),
      [badgeAt(2)]: solidPng(64, 32, [0, 0, 255, 255]),
    });
    await fakeOnlineAnswers(launched, { profile: { badges: OWN_BADGES, monthly: OWN_MONTHS } });
    await openSyntheticReplayStudio(launched);
    await entry('user:id:21', user(21, NEWCOMER), DAY);
  }, 300_000);

  afterAll(async () => {
    await launched?.close();
  });

  it('leaves the card no badge and no month, also once the website is asked again', async () => {
    await showPlayerCard();
    await untilValue(
      () => page.locator(`${badgeCells} img`).count(),
      (count) => count === OWN_BADGES.length,
    );
    const own = await cardPicture();
    await page.click(button);
    await page.click(`${row} >> text=${NEWCOMER}`);
    await untilValue(playerOfCard, (value) => (value as { name?: string })?.name === NEWCOMER);
    await expectNoBadgesNorMonths();
    const filled = await untilValue(cardPicture, (hash) => hash !== own);
    await fakeOnlineAnswers(launched, {
      profile: {
        badges: [...OWN_BADGES, 'Fake Badge C'],
        monthly: [...OWN_MONTHS, ['2026-11', 90]],
      },
    });
    await openReplayAgain();
    await untilValue(
      () => onlineAsks(launched),
      (asks) => asks.includes('osuApi.user'),
    );
    await showPlayerCard();
    await expectNoBadgesNorMonths();
    await untilValue(cardPicture, (hash) => hash === filled);
    expect(launched.consoleErrors).toEqual([]);
  });

  it('stays open under presses elsewhere, until a selection or the studio is left', async () => {
    await page.click(button);
    await page.waitForSelector(row);
    await page.click(`${inspector} [data-studio="player-reset-name"]`);
    await untilValue(playerOfCard, (value) => !('name' in (value as object)));
    expect(await page.locator(list).count()).toBe(1);
    await page.click(`${inspector} [data-field="player-level"]`);
    expect(await page.evaluate(() => document.activeElement?.getAttribute('data-field'))).toBe(
      'player-level',
    );
    expect(await page.locator(list).count()).toBe(1);

    await selectClipAndShow(page, '[data-clip="results"]');
    await page.waitForSelector(list, { state: 'detached' });
    await showPlayerCard();
    await page.waitForSelector(button);
    expect(await page.locator(list).count()).toBe(0);

    await page.click(button);
    await page.waitForSelector(row);
    // Out of the search field, where E is a letter.
    await page.evaluate(() => (document.activeElement as HTMLElement).blur());
    await page.keyboard.press('KeyE');
    await page.waitForSelector('.playback:not([data-studio])');
    await page.keyboard.press('KeyE');
    await page.waitForSelector('.playback[data-studio]');
    await page.waitForSelector(list, { state: 'detached' });
    expect(await page.getAttribute(button, 'aria-expanded')).toBe('false');
  });
});
