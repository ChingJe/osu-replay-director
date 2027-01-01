// End-to-end check of the library's osu! API parts: the "Paste score link…" dialog, the detail
// panel's online leaderboard, the look-up of a replay's missing beatmap, and the API label of a
// downloaded replay. The `osuApi.*` channels are answered in the main process by made-up data
// (the real ones need the user's API key); a download imports a synthetic replay through the
// library as the real one does, and the replays it imported are listed with their score id.
// Without the API, each part says it needs it and links to how to set it up. Every player
// name, score id and beatmap here is fictional.
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeZip } from '../test-support/archives.ts';
import { osrFile } from '../test-support/osr.ts';
import { hadJustNow } from '../test-support/website-answer.ts';
import { answerImportDialog, launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { waitForStableLayout } from './layout.ts';
import { addFullestRow, misfits, removeFullestRows, setListWidth } from './replay-rows.ts';
import { clickTrackWav, syntheticOsuFile } from './synthetic-map.ts';
import {
  SYNTHETIC_REPLAY_RESULT,
  syntheticBeatmapMd5,
  syntheticReplayFrames,
} from './synthetic-replay.ts';
import { saveShot } from './shots.ts';
import { quietFor } from './timing.ts';

/**
 * A selection "rests" after this long (a second); the tests watch a little longer to see that
 * nothing is asked for before it has, or when it is left.
 */
const REST_MS = 1200;

let launched: LaunchedApp;
let page: Page;

/** Three difficulties: ranked on the made-up website, graveyarded there, and not there. */
const DIFFICULTIES = {
  ranked: syntheticOsuFile('click.wav', 'Auto Test'),
  graveyard: syntheticOsuFile('click.wav', 'Graveyard Test'),
  local: syntheticOsuFile('click.wav', 'Local Only'),
};
const MD5 = {
  ranked: syntheticBeatmapMd5(DIFFICULTIES.ranked),
  graveyard: syntheticBeatmapMd5(DIFFICULTIES.graveyard),
  local: syntheticBeatmapMd5(DIFFICULTIES.local),
  /** The beatmap of a replay the library does not have; the website has it. */
  missing: 'a1b2c3d4e5f60718293a4b5c6d7e8f90',
};

/** The made-up scores: id, player, whether the website keeps the replay. */
const SCORES = [
  { scoreId: 5001, username: 'Fake Player One', hasReplay: true, pp: 151.2 },
  { scoreId: 5002, username: 'Fake Player Two', hasReplay: false, pp: 140.5 },
  { scoreId: 5003, username: 'Fake Player Three', hasReplay: true, pp: 98.7 },
] as const;
/** A score on the missing beatmap. */
const MISSING_SCORE = { scoreId: 5009, username: 'Fake Player Nine', hasReplay: true, pp: 75 };

const STATUS = (state: string) => ({
  state,
  clientId: state === 'notConfigured' ? null : 12345,
  requestsLastMinute: 0,
  requestsPerMinute: 30,
  keychain: 'Test keychain',
  checkedAt: null,
});

function websiteBeatmap(md5: string, version: string, status: string, beatmapId: number) {
  return {
    beatmapId,
    beatmapsetId: 9000 + beatmapId,
    md5,
    version,
    title: 'Synthetic Song',
    artist: 'Synthetic Artist',
    creator: 'Test Mapper',
    status,
    maxCombo: 7,
    playCount: 100,
    passCount: 40,
    favouriteCount: 3,
    rankedDate: null,
  };
}

const BEATMAPS = {
  [MD5.ranked]: websiteBeatmap(MD5.ranked, 'Auto Test', 'ranked', 101),
  [MD5.graveyard]: websiteBeatmap(MD5.graveyard, 'Graveyard Test', 'graveyard', 102),
  [MD5.missing]: {
    ...websiteBeatmap(MD5.missing, 'Fake Insane', 'loved', 103),
    title: 'Another Made-up Song',
    artist: 'Made-up Band',
    creator: 'Made-up Mapper',
  },
};

function websiteScore(
  score: { scoreId: number; username: string; hasReplay: boolean; pp: number },
  index: number,
  beatmapId: number,
) {
  return {
    scoreId: score.scoreId,
    legacyScoreId: null,
    user: { userId: 700 + index, username: score.username, countryCode: 'NZ' },
    beatmapId,
    mods: index === 1 ? [{ acronym: 'HD' }] : [],
    statistics: {
      great: 4,
      ok: 1,
      meh: 0,
      miss: index,
      largeTickHit: 0,
      largeTickMiss: 0,
      smallTickHit: 0,
      smallTickMiss: 0,
      sliderTailHit: 1,
    },
    maxCombo: 7 - index,
    accuracy: 0.9333 - index * 0.05,
    rank: index === 0 ? 'A' : 'B',
    pp: score.pp,
    totalScore: 900_000 - index * 10_000,
    legacyTotalScore: null,
    endedAt: Date.UTC(2026, 3, 10 + index),
    passed: true,
    hasReplay: score.hasReplay,
  };
}

/** What the fake answers with, and what it saw; kept in the main process. */
interface Fake {
  state: string;
  /** How `osuApi.leaderboard` answers: at once, after `release()`, or with an error. */
  leaderboard: 'ok' | 'held' | 'rateLimited' | 'failed';
  release: (() => void) | null;
  /** Replays the fake imported (not those answered as already in the library). */
  imports: number;
  /** URLs given to the system's browser. */
  opened: string[];
  /** How many times `osuApi.scoreLink` was asked. */
  scoreLinks: number;
  /** The requests the website would have received: beatmap look-ups and leaderboards. */
  websiteRequests: number;
  /** What the app's cache would hold: looked-up beatmaps (MD5) and leaderboards (beatmap id). */
  keptBeatmaps: string[];
  keptBoards: number[];
}

/**
 * Answers the `osuApi.*` channels in the main process with made-up data. A download imports the
 * score's synthetic replay file through `library.import`, and `library.listReplays` marks the
 * replays imported so with their score id, as the real download does.
 */
async function fakeOsuApi(files: Record<number, string>): Promise<void> {
  const board = SCORES.map((score, index) => websiteScore(score, index, 101));
  const previews: Record<string, { score: ReturnType<typeof websiteScore>; md5: string }> = {
    ...Object.fromEntries(board.map((score) => [score.scoreId, { score, md5: MD5.ranked }])),
    [MISSING_SCORE.scoreId]: { score: websiteScore(MISSING_SCORE, 0, 103), md5: MD5.missing },
  };
  await launched.app.evaluate(
    ({ ipcMain, shell }, data) => {
      type Handler = (event: unknown, ...args: unknown[]) => Promise<unknown> | unknown;
      type Result = { ok: true; value: unknown } | { ok: false; error: unknown };
      const handlers = (ipcMain as unknown as { _invokeHandlers: Map<string, Handler> })
        ._invokeHandlers;
      const original = handlers.get('ord:invoke')!;
      // The preload's own channel for the paths of dropped files.
      const drop = handlers.get('ord:drop')!;
      const fake = {
        state: 'notConfigured',
        leaderboard: 'ok',
        release: null as (() => void) | null,
        imports: 0,
        opened: [] as string[],
        scoreLinks: 0,
        websiteRequests: 0,
        keptBeatmaps: [] as string[],
        keptBoards: [] as number[],
      };
      (globalThis as unknown as { ordFakeOsuApi: typeof fake }).ordFakeOsuApi = fake;
      shell.openExternal = async (url: string) => {
        fake.opened.push(url);
      };
      /** Score id of each replay file name the fake imported. */
      const imported = new Map<string, number>();
      /** Replay id of each score downloaded. */
      const byScore = new Map<number, string>();
      const failure = (code: string, message: string): Result => ({
        ok: false,
        error: { code, message },
      });
      const answered = (value: unknown): Result => ({
        ok: true,
        value: { value, fetchedAt: data.answeredAt, expired: null },
      });
      const ask = (event: unknown, channel: string, request: unknown) =>
        original(event, channel, request) as Promise<Result>;
      const answer = async (
        event: unknown,
        channel: string,
        request: Record<string, unknown>,
      ): Promise<Result | undefined> => {
        switch (channel) {
          case 'osuApi.status':
            return {
              ok: true,
              value: { ...data.status, state: fake.state, clientId: data.status.clientId },
            };
          case 'osuApi.beatmap': {
            const md5 = request.md5 as string;
            fake.websiteRequests += 1;
            fake.keptBeatmaps.push(md5);
            return answered(data.beatmaps[md5] ?? null);
          }
          case 'osuApi.cachedBeatmap': {
            const md5 = request.md5 as string;
            const kept = fake.keptBeatmaps.includes(md5);
            return { ok: true, value: kept ? (data.beatmaps[md5] ?? null) : null };
          }
          case 'osuApi.cachedLeaderboard': {
            const id = request.beatmapId as number;
            return {
              ok: true,
              value: fake.keptBoards.includes(id)
                ? { beatmapId: id, mods: [], scores: data.board, fetchedAt: 0 }
                : null,
            };
          }
          case 'osuApi.leaderboard':
            fake.websiteRequests += 1;
            if (fake.leaderboard === 'rateLimited')
              return failure('API_RATE_LIMITED', 'Too many requests.');
            if (fake.leaderboard === 'failed')
              return failure('API_UNREACHABLE', 'The website cannot be reached.');
            if (fake.leaderboard === 'held')
              await new Promise<void>((resolve) => {
                fake.release = resolve;
              });
            fake.keptBoards.push(request.beatmapId as number);
            return answered({
              beatmapId: request.beatmapId,
              mods: [],
              scores: data.board,
              fetchedAt: 0,
            });
          case 'osuApi.scoreLink': {
            fake.scoreLinks += 1;
            const id = /([0-9]+)\/?$/.exec(String(request.link))?.[1] ?? '';
            const preview = data.previews[id];
            if (preview === undefined) return failure('NOT_FOUND', 'No such score.');
            const sets = await ask(event, 'library.listBeatmapSets', {});
            const set =
              sets.ok &&
              (sets.value as { id: string; difficulties: { md5: string }[] }[]).find((entry) =>
                entry.difficulties.some((difficulty) => difficulty.md5 === preview.md5),
              );
            return {
              ok: true,
              value: {
                link: { kind: 'score', id: Number(id) },
                score: preview.score,
                beatmap: data.beatmaps[preview.md5],
                libraryBeatmap: set ? { setId: set.id, md5: preview.md5 } : null,
              },
            };
          }
          case 'osuApi.downloadReplay': {
            const scoreId = (request.score as { id: number }).id;
            const known = byScore.get(scoreId);
            if (known !== undefined) {
              return {
                ok: true,
                value: { path: '', ok: true, type: 'replay', id: known, change: 'unchanged' },
              };
            }
            const file = data.files[scoreId];
            if (file === undefined) return failure('REPLAY_UNAVAILABLE', 'No replay.');
            imported.set(file.split(/[\\/]/).pop()!, scoreId);
            const dropped = (await drop(event, 'library.dropFiles', { paths: [file] })) as Result;
            if (!dropped.ok) return dropped;
            const tokens = (dropped.value as { ok: boolean; token?: string }[]).map(
              (entry) => entry.token ?? '',
            );
            const result = await ask(event, 'library.import', { tokens });
            if (!result.ok) return result;
            const first = (result.value as { ok: boolean; id: string }[])[0]!;
            if (first.ok) {
              byScore.set(scoreId, first.id);
              fake.imports += 1;
            }
            return { ok: true, value: first };
          }
          case 'library.listReplays': {
            const listed = await ask(event, channel, request);
            if (!listed.ok) return listed;
            return {
              ok: true,
              value: (listed.value as { fileName: string }[]).map((replay) => {
                const scoreId = imported.get(replay.fileName);
                return scoreId === undefined ? replay : { ...replay, apiScoreId: scoreId };
              }),
            };
          }
          default:
            return undefined;
        }
      };
      handlers.set('ord:invoke', async (event, channel, request) => {
        const value = await answer(
          event,
          String(channel),
          (request ?? {}) as Record<string, unknown>,
        );
        return value ?? original(event, channel, request);
      });
    },
    {
      status: STATUS('notConfigured'),
      beatmaps: BEATMAPS,
      board,
      previews,
      files,
      answeredAt: hadJustNow(),
    },
  );
}

/** Changes the fake, then announces the API's state as the main process does. */
async function setFake(
  patch: Partial<Pick<Fake, 'state' | 'leaderboard'>> & { forgetCache?: boolean },
) {
  await launched.app.evaluate(
    ({ BrowserWindow }, { patch, status }) => {
      const fake = (globalThis as unknown as { ordFakeOsuApi: Fake }).ordFakeOsuApi;
      const { forgetCache, ...changes } = patch;
      Object.assign(fake, changes);
      if (forgetCache === true) {
        fake.keptBeatmaps = [];
        fake.keptBoards = [];
      }
      if (patch.state !== undefined) {
        BrowserWindow.getAllWindows()[0]!.webContents.mainFrame.send(
          'ord:event',
          'osuApi.changed',
          { ...status, state: patch.state },
        );
      }
    },
    { patch, status: STATUS(patch.state ?? 'notConfigured') },
  );
}

async function readFake(): Promise<
  Pick<Fake, 'imports' | 'opened' | 'scoreLinks' | 'websiteRequests'>
> {
  return launched.app.evaluate(() => {
    const { imports, opened, scoreLinks, websiteRequests } = (
      globalThis as unknown as { ordFakeOsuApi: Fake }
    ).ordFakeOsuApi;
    return { imports, opened, scoreLinks, websiteRequests };
  });
}

/** Presses "Load leaderboard" and waits for the answer to show (state `settled`). */
async function loadLeaderboard(settled: string): Promise<void> {
  await page.click('#online-leaderboard [data-action="leaderboard-load"]');
  await page.waitForSelector(`#online-leaderboard[data-state="${settled}"]`);
}

/** Screenshots at the two window sizes the screens are designed for, then back to the usual one. */
async function shotAtSizes(name: string): Promise<void> {
  for (const [width, height] of [
    [1920, 1080],
    [1280, 720],
  ] as const) {
    await page.setViewportSize({ width, height });
    await waitForStableLayout(page, ['body']);
    await saveShot(page, `${name}-${width}.png`);
  }
  await page.setViewportSize({ width: 1440, height: 900 });
}

async function selectDifficulty(md5: string): Promise<void> {
  await page.click(`#detail .difficulty-row[data-md5="${md5}"]`);
  await page.waitForSelector(`#detail .difficulty-row[data-md5="${md5}"][aria-selected="true"]`);
}

async function openOnlineTab(): Promise<void> {
  await page.click('[data-subtab="online"]');
  await page.waitForSelector('#online-leaderboard');
}

/** Goes back from a playback to the library. */
async function leavePlayback(): Promise<void> {
  await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
  await page.keyboard.press('Escape');
  // The list is there also when the replays tab hides it.
  await page.waitForSelector('#beatmap-sets[data-state="ready"]', { state: 'attached' });
}

async function openScoreLinkDialog(): Promise<void> {
  await page.click('#import-button');
  await page.click('[data-item="score-link"]');
  await page.waitForSelector('dialog[data-dialog="score-link"]');
}

/** A synthetic replay of the ranked difficulty by `playerName`. */
function scoreReplay(playerName: string, timestamp: number): Uint8Array {
  return osrFile({
    beatmapMd5: MD5.ranked,
    playerName,
    counts: SYNTHETIC_REPLAY_RESULT.counts,
    maxCombo: SYNTHETIC_REPLAY_RESULT.maxCombo,
    score: 0,
    timestamp,
    frames: syntheticReplayFrames(DIFFICULTIES.ranked),
    stableStartFrames: true,
  });
}

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
  await page.setViewportSize({ width: 1440, height: 900 });
  const downloads = path.join(launched.tempDir, 'downloads');
  await mkdir(downloads, { recursive: true });
  const files: Record<number, string> = {};
  for (const [scoreId, playerName, timestamp] of [
    [5001, 'Fake Player One', Date.UTC(2026, 3, 10)],
    [5003, 'Fake Player Three', Date.UTC(2026, 3, 12)],
    [5009, 'Fake Player Nine', Date.UTC(2026, 3, 13)],
  ] as const) {
    const file = path.join(downloads, `score-${scoreId}.osr`);
    await writeFile(
      file,
      scoreId === 5009
        ? osrFile({ beatmapMd5: MD5.missing, playerName, timestamp, counts: { n300: 1 } })
        : scoreReplay(playerName, timestamp),
    );
    files[scoreId] = file;
  }
  await fakeOsuApi(files);
  // Asked for the API's state again, now that the fake answers.
  await page.reload();
});

afterAll(async () => {
  await launched?.close();
});

describe('the osu! API in the library', () => {
  it('offers the score link on the welcome, and says until then that it needs the API', async () => {
    await page.waitForSelector('#onboarding');
    const card = page.locator('[data-card="score-link"]');
    expect(await card.isDisabled()).toBe(false);
    expect(await card.textContent()).toContain('Needs osu! API');
    await card.click();
    const dialog = page.locator('dialog[data-dialog="score-link"]');
    await dialog.waitFor();
    expect(await dialog.locator('#score-link-input').isDisabled()).toBe(true);
    expect(await dialog.locator('[data-state="api-missing"]').textContent()).toContain(
      'osu! API required',
    );
    await saveShot(page, 'online-score-link-no-api.png');
    // "Set up osu! API…" closes the dialog and opens the settings where the API is connected.
    await dialog.locator('[data-action="api-setup"]').click();
    await page.waitForSelector('.settings__page[data-category="api"]');
    // The dialog leaves the page on its close event, a moment after the settings are drawn.
    await page.waitForSelector('dialog[data-dialog="score-link"]', { state: 'detached' });
    await page.keyboard.press('Escape');
    await page.waitForSelector('.settings', { state: 'detached' });

    await setFake({ state: 'connected' });
    await page.waitForFunction(
      () => !document.querySelector('[data-card="score-link"]')?.textContent?.includes('Needs'),
    );
    await card.click();
    expect(await page.locator('#score-link-input').isDisabled()).toBe(false);
    await page.keyboard.press('Escape');
    await setFake({ state: 'notConfigured' });
    await page.waitForFunction(() =>
      document.querySelector('[data-card="score-link"]')?.textContent?.includes('Needs'),
    );
  });

  it('turns the online parts into notes about the API until it is set up', async () => {
    const picked = path.join(launched.tempDir, 'picked');
    await mkdir(picked, { recursive: true });
    const set = path.join(picked, 'Synthetic Artist - Synthetic Song.osz');
    await writeFile(
      set,
      makeZip([
        ...Object.values(DIFFICULTIES).map((text, index) => ({
          name: `Synthetic Artist - Synthetic Song (Test Mapper) [${['Auto Test', 'Graveyard Test', 'Local Only'][index]}].osu`,
          data: text,
        })),
        { name: 'click.wav', data: clickTrackWav(8000), deflate: true },
      ]),
    );
    const missing = path.join(picked, 'Someone - Another Song [Insane].osr');
    await writeFile(
      missing,
      osrFile({ beatmapMd5: MD5.missing, playerName: 'Someone', counts: { n300: 1 } }),
    );
    await answerImportDialog(launched.app, [set, missing]);
    await page.click('[data-card="files"]');
    await page.waitForSelector('#detail[data-state="ready"]');
    await selectDifficulty(MD5.ranked);

    await page.click('#import-button');
    expect(await page.textContent('[data-item="score-link"]')).toContain('Needs osu! API');
    await page.keyboard.press('Escape');

    await openOnlineTab();
    expect(await page.getAttribute('#online-leaderboard', 'data-state')).toBe('api-missing');
    expect(await page.textContent('#online-leaderboard')).toContain('Set up osu! API');
    await saveShot(page, 'online-leaderboard-no-api.png');

    // The replay without a beatmap keeps its MD5 and Copy, and offers no look-up.
    await page.click('[data-tab="replays"]');
    await page.click('#replay-table [data-unknown]');
    await page.waitForSelector('#unmatched-replay [data-action="copy-md5"]');
    expect(await page.locator('#beatmap-lookup').count()).toBe(0);
    await page.click('[data-tab="beatmaps"]');
  });

  it('waits for "Load leaderboard" once the API is set up, then loads', async () => {
    await setFake({ state: 'connected', leaderboard: 'held' });
    await page.waitForSelector('#online-leaderboard[data-state="idle"]');
    expect(await page.textContent('#online-leaderboard')).toContain('Load leaderboard');
    await saveShot(page, 'online-leaderboard-idle.png');
    await shotAtSizes('online-leaderboard-idle');
    // Resting on the difficulty sends nothing.
    await quietFor(REST_MS);
    expect((await readFake()).websiteRequests).toBe(0);
    await page.click('#online-leaderboard [data-action="leaderboard-load"]');
    await page.waitForSelector('#online-leaderboard[data-state="loading"]');
    await saveShot(page, 'online-leaderboard-loading.png');
    await expect
      .poll(() =>
        launched.app.evaluate(
          () => (globalThis as unknown as { ordFakeOsuApi: Fake }).ordFakeOsuApi.release !== null,
        ),
      )
      .toBe(true);
    await launched.app.evaluate(() =>
      (globalThis as unknown as { ordFakeOsuApi: Fake }).ordFakeOsuApi.release?.(),
    );
    await page.waitForSelector('#online-leaderboard[data-state="ready"]');
    const rows = await page.$$eval('#online-leaderboard [data-score]', (items) =>
      items.map((item) => ({
        score: item.getAttribute('data-score'),
        text: item.textContent,
        download: (item.querySelector('[data-action="download-score"]') as HTMLButtonElement)
          .disabled,
      })),
    );
    expect(rows.map((row) => row.score)).toEqual(['5001', '5002', '5003']);
    expect(rows[0]?.text).toContain('#1');
    expect(rows[0]?.text).toContain('Fake Player One');
    expect(rows[0]?.text).toContain('151.2');
    expect(rows[1]?.text).toContain('HD');
    // The website keeps no replay of the second score.
    expect(rows.map((row) => row.download)).toEqual([false, true, false]);
    const list = '#online-leaderboard .replay-rows';
    await addFullestRow(page, list);
    for (const width of [300, 425, 525, 560, 605, 640, 800, 1200]) {
      await setListWidth(page, width);
      // From 800 px the name has room to be whole.
      const whole = width >= 800;
      expect(await misfits(page, list, { whole }), `${width}`).toEqual([]);
    }
    await setListWidth(page, null);
    await removeFullestRows(page);
    await saveShot(page, 'online-leaderboard.png');
  });

  it('says why a difficulty has no leaderboard', async () => {
    await setFake({ leaderboard: 'ok' });
    await selectDifficulty(MD5.graveyard);
    await page.waitForSelector('#online-leaderboard[data-state="idle"]');
    await loadLeaderboard('unranked');
    expect(await page.textContent('#online-leaderboard')).toContain('graveyarded');
    expect(
      await page.getAttribute('#online-leaderboard [data-action="open-website"]', 'href'),
    ).toBe('https://osu.ppy.sh/beatmapsets/9102#osu/102');
    await selectDifficulty(MD5.local);
    await page.waitForSelector('#online-leaderboard[data-state="idle"]');
    await loadLeaderboard('notOnWebsite');
    expect(await page.textContent('#online-leaderboard')).toContain('Not on the osu! website');
    await saveShot(page, 'online-leaderboard-not-on-website.png');
    // Back on one that was loaded: shown at once, nothing asked.
    const before = (await readFake()).websiteRequests;
    await selectDifficulty(MD5.ranked);
    await page.waitForSelector('#online-leaderboard[data-state="ready"]');
    expect((await readFake()).websiteRequests).toBe(before);
  });

  it('downloads a score’s replay from the leaderboard and plays it', async () => {
    const row = page.locator('#online-leaderboard [data-score="5003"]');
    await row.locator('[data-action="download-score"]').click();
    await row.locator('[data-action="play-score"]').waitFor();
    await page.waitForSelector('.toast:has-text("Downloaded the replay of Fake Player Three")');
    expect((await readFake()).imports).toBe(1);
    await row.locator('[data-action="play-score"]').click();
    await leavePlayback();

    // The replay is listed under the difficulty with the API label.
    await page.waitForSelector('#detail [data-replay]');
    const local = page.locator('#detail [data-replay]').first();
    expect(await local.textContent()).toContain('Fake Player Three');
    expect(await local.locator('.src--api').textContent()).toBe('API');
    expect(await local.locator('.src--imported').count()).toBe(0);
  });

  it('shows a leaderboard the app holds from before at once, without a request', async () => {
    // The screen was set up again after the playback: it remembers nothing, but the cache does.
    const before = (await readFake()).websiteRequests;
    await openOnlineTab();
    await page.waitForSelector('#online-leaderboard[data-state="ready"]');
    expect(await page.locator('#online-leaderboard [data-score]').count()).toBe(3);
    await quietFor(REST_MS);
    expect((await readFake()).websiteRequests).toBe(before);
  });

  it('tells a rate limit and a failure apart, and retries', async () => {
    // A screen that remembers nothing, over a cache that holds nothing.
    await setFake({ leaderboard: 'rateLimited', forgetCache: true });
    await page.reload();
    await page.waitForSelector('#beatmap-sets[data-state="ready"]');
    await openOnlineTab();
    await page.waitForSelector('#online-leaderboard[data-state="idle"]');
    await page.click('#online-leaderboard [data-action="leaderboard-load"]');
    await page.waitForSelector('#online-leaderboard [data-state="rate-limited"]');
    expect(await page.textContent('#online-leaderboard')).toContain('Too many requests');
    await saveShot(page, 'online-leaderboard-rate-limited.png');
    await setFake({ leaderboard: 'failed' });
    await page.click('[data-action="leaderboard-retry"]');
    await page.waitForSelector('#online-leaderboard [data-state="failed"]');
    expect(await page.textContent('#online-leaderboard')).toContain('cannot be reached');
    await setFake({ leaderboard: 'ok' });
    await page.click('[data-action="leaderboard-retry"]');
    await page.waitForSelector('#online-leaderboard[data-state="ready"]');
    // The replay downloaded before plays at once.
    expect(await page.locator('[data-score="5003"] [data-action="play-score"]').count()).toBe(1);
  });

  it('loads by itself once "Auto-load leaderboards" is on, and warns about the requests', async () => {
    // After the reload nothing is loaded and the cache holds nothing for the graveyard one.
    await selectDifficulty(MD5.graveyard);
    await page.waitForSelector('#online-leaderboard[data-state="idle"]');
    await page.click('#online-leaderboard [data-action="leaderboard-auto-setting"]');
    await page.waitForSelector('.settings__page[data-category="api"]');
    const row = '[data-setting="auto-load-leaderboard"]';
    expect(await page.locator(`${row} [data-note="warning"]`).isVisible()).toBe(false);
    await page.click(`${row} [data-switch="autoLoadLeaderboard"]`);
    await page.waitForSelector(`${row} [data-note="warning"]`, { state: 'visible' });
    expect(await page.textContent(`${row} [data-note="warning"]`)).toContain('30 a minute');
    await saveShot(page, 'settings-auto-load-leaderboard.png');
    await shotAtSizes('settings-auto-load-leaderboard');
    await page.keyboard.press('Escape');
    await page.waitForSelector('.settings', { state: 'detached' });
    // The panel behind it asks by itself now.
    await page.waitForSelector('#online-leaderboard[data-state="unranked"]');
  });

  it('asks for nothing when the tab is left before the selection has rested', async () => {
    const before = (await readFake()).websiteRequests;
    await selectDifficulty(MD5.local);
    await page.click('[data-subtab="local"]');
    await quietFor(REST_MS);
    expect((await readFake()).websiteRequests).toBe(before);
    // Back on the online tab, it rests there and is asked for.
    await page.click('[data-subtab="online"]');
    await page.waitForSelector('#online-leaderboard[data-state="notOnWebsite"]');
    expect((await readFake()).websiteRequests).toBe(before + 1);
  });

  it('downloads the replay of a pasted score link, selects it and plays it', async () => {
    await openScoreLinkDialog();
    const dialog = page.locator('dialog[data-dialog="score-link"]');
    await page.fill('#score-link-input', 'https://osu.ppy.sh/beatmapsets/1');
    await page.press('#score-link-input', 'Enter');
    await page.waitForSelector('#score-link-result[data-state="invalid"]');
    expect(await dialog.locator('[data-action="score-download"]').isDisabled()).toBe(true);

    await page.fill('#score-link-input', 'https://osu.ppy.sh/scores/404');
    await page.press('#score-link-input', 'Enter');
    await page.waitForSelector('#score-link-result[data-state="failed"]');
    expect(await page.textContent('#score-link-result')).toContain('no osu!standard score');

    await page.fill('#score-link-input', 'https://osu.ppy.sh/scores/5001');
    await page.press('#score-link-input', 'Enter');
    await page.waitForSelector('#score-link-result[data-state="preview"]');
    expect(await dialog.locator('[data-field="player"]').textContent()).toBe('Fake Player One');
    expect(await dialog.locator('[data-field="beatmap"]').textContent()).toBe(
      'Synthetic Artist - Synthetic Song [Auto Test]',
    );
    expect(await dialog.locator('[data-field="in-library"]').count()).toBe(1);
    // The same link is not asked about again (Enter, or the paste of the same text).
    const asked = (await readFake()).scoreLinks;
    await page.press('#score-link-input', 'Enter');
    await dialog.locator('[data-action="score-look-up"]').click();
    expect((await readFake()).scoreLinks).toBe(asked);
    expect(await page.getAttribute('#score-link-result', 'data-state')).toBe('preview');
    await saveShot(page, 'online-score-link-preview.png');
    // In every theme: what a theme does to the detail panel's figures must leave these alone.
    const chosen = await page.getAttribute('html', 'data-theme');
    for (const theme of ['a', 'b', 'c']) {
      const cells = await page.$$eval(
        '#score-link-result .score-link__stats > div',
        (found, name) => {
          document.documentElement.dataset.theme = name;
          return found.map((cell) => {
            const box = cell.getBoundingClientRect();
            return { top: box.top, shown: box.width > 0 && box.height > 0 };
          });
        },
        theme,
      );
      await saveShot(page, `online-score-link-theme-${theme}.png`);
      expect(cells, theme).toEqual(Array(4).fill({ top: cells[0]?.top, shown: true }));
    }
    await page.evaluate((name) => (document.documentElement.dataset.theme = name!), chosen);

    await dialog.locator('[data-action="score-download"]').click();
    await page.waitForSelector('#score-link-result[data-state="done"]');
    expect(await dialog.locator('[data-action="score-download"]').textContent()).toBe('Play');
    expect((await readFake()).imports).toBe(2);
    // Behind the dialog, the replay is selected in the replays tab.
    expect(await page.getAttribute('[data-tab="replays"]', 'aria-selected')).toBe('true');
    const selected = await page.textContent('#replay-table [aria-selected="true"]');
    expect(selected).toContain('Fake Player One');
    expect(selected).toContain('API');
    await saveShot(page, 'online-score-link-done.png');

    await dialog.locator('[data-action="score-download"]').click();
    await leavePlayback();
    expect(await page.textContent('#replay-table [aria-selected="true"]')).toContain(
      'Fake Player One',
    );
  });

  it('does not download a replay the library already has', async () => {
    await openScoreLinkDialog();
    await page.fill('#score-link-input', 'osu.ppy.sh/scores/5001');
    await page.press('#score-link-input', 'Enter');
    await page.waitForSelector('#score-link-result[data-state="preview"]');
    await page.click('dialog [data-action="score-download"]');
    await page.waitForSelector('#score-link-result[data-state="done"]');
    expect(await page.textContent('#score-link-result')).toContain('already in the library');
    expect((await readFake()).imports).toBe(2);
    await page.keyboard.press('Escape');
  });

  it('downloads the replay of a score whose beatmap the library lacks', async () => {
    await openScoreLinkDialog();
    await page.fill('#score-link-input', 'https://osu.ppy.sh/scores/5009');
    await page.press('#score-link-input', 'Enter');
    await page.waitForSelector('#score-link-result[data-state="preview"]');
    const note = page.locator('dialog [data-field="not-in-library"]');
    expect(await note.locator('[data-action="open-website"]').getAttribute('href')).toBe(
      'https://osu.ppy.sh/beatmapsets/9103#osu/103',
    );
    await saveShot(page, 'online-score-link-missing-beatmap.png');
    await page.click('dialog [data-action="score-download"]');
    await page.waitForSelector('#score-link-result[data-state="done"]');
    expect(await page.textContent('#score-link-result')).toContain('import its beatmap');
    expect(await page.locator('dialog [data-action="score-download"]').isDisabled()).toBe(true);
    await page.keyboard.press('Escape');
    expect(await page.textContent('#replay-table [aria-selected="true"]')).toContain(
      'Fake Player Nine',
    );
  });

  it('looks up the missing beatmap of a replay and opens its page in the browser', async () => {
    await page.click('#replay-table [data-unknown]');
    await page.click('#beatmap-lookup [data-action="look-up"]');
    await page.waitForSelector('#beatmap-lookup[data-state="found"]');
    expect(await page.textContent('#beatmap-lookup [data-field="online-beatmap"]')).toBe(
      'Made-up Band - Another Made-up Song [Fake Insane]',
    );
    expect(await page.textContent('#unmatched-replay [data-field="md5"]')).toBe(MD5.missing);
    await saveShot(page, 'online-beatmap-lookup.png');
    await page.click('#beatmap-lookup [data-action="open-website"]');
    await expect
      .poll(async () => (await readFake()).opened)
      .toEqual(['https://osu.ppy.sh/beatmapsets/9103#osu/103']);
    expect(launched.consoleErrors).toEqual([]);
  });
});
