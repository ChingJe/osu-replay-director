/**
 * The MD5 the play's scene data looks the website's beatmap up by: for a play with no MD5 of its
 * own (Auto), the library's whole listing is asked for once for the playback, not again each time
 * a leaderboard answers and the scene data is made again; another difficulty or another replay
 * is looked up again. The real widget feed, leaderboards and scene data cache, with a bridge that
 * counts what is asked. And how long the scene data waits for the playback's sources. Every name and number is made up.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_BOARD_QUERY,
  NATURAL_TUNING_DEFAULTS,
  createGame,
  framesWithUpdates,
  parseBeatmap,
  processBeatmap,
  recordPlay,
} from '@ord/core';
import type {
  BoardQuery,
  IpcChannel,
  IpcRequest,
  IpcResult,
  NormalizedAutoCursor,
  OrdBridge,
  Replay,
} from '@ord/core';
import { replyOn } from '../../../test-support/website-answer.ts';
import { osuFile } from '../../../test-support/osu-file.ts';
import { SAMPLE_USER, sampleScore } from '../../../test-support/scene-data.ts';
import { until } from '../../../test-support/timing.ts';
import { autoFrames } from '../src/playback/auto-frames.ts';
import { autoRules } from '../src/playback/auto-play.ts';
import type { PlayData, PlayTarget } from '../src/playback/load.ts';
import { feedWidgets } from '../src/playback/feed-widgets.ts';
import { WidgetFeed } from '../src/playback/widget-sources.ts';
import {
  PlayScenesCache,
  loadPlayScenes,
  sourcesInTime,
} from '../src/studio/preview/play-scenes.ts';

const MD5_A = 'a'.repeat(32);
const MD5_B = 'b'.repeat(32);
const MD5_REPLAY = 'c'.repeat(32);
const OBJECTS = 8;
const SPACING = 300;
const CURSOR = {
  style: 'lazer',
  keys: 'single',
  seed: 1,
  tuning: NATURAL_TUNING_DEFAULTS,
} as unknown as NormalizedAutoCursor;

const PARSED = parseBeatmap(
  osuFile({
    timingPoints: ['0,300,4,1,0,70,1,0'],
    hitObjects: Array.from(
      { length: OBJECTS },
      (_, i) => `${64 + i * 40},${48 + i * 30},${1000 + i * SPACING},1,0,0:0:0:0:`,
    ),
  }),
  'stable',
);

const TARGET_A: PlayTarget = { setId: 'imported:set', filename: 'a.osu', skinId: 'builtin:clean' };
const TARGET_B: PlayTarget = { ...TARGET_A, filename: 'b.osu' };

const custom = (combo: string): BoardQuery => ({
  ...DEFAULT_BOARD_QUERY,
  mods: { mode: 'custom', combos: [combo], hd: false, sd: true, pf: true },
});
/** The global board, HR's and DT's (which asks for NC too): four requests. */
const QUERIES: BoardQuery[] = [{ ...DEFAULT_BOARD_QUERY }, custom('HR'), custom('DT')];

/**
 * A bridge with the website's and the library's answers; the leaderboards' answers wait until
 * `held` lets them go. `calls` counts the channels asked, `beatmaps` lists the MD5s the website's
 * beatmap was asked for by. With `listsLate`, the library's first listing does not have the set yet.
 */
function bridge(listsLate = false) {
  const calls = new Map<IpcChannel, number>();
  const beatmaps: string[] = [];
  const held: (() => void)[] = [];
  const answers: Partial<Record<IpcChannel, (request: never) => unknown>> = {
    'osuApi.status': () => ({ state: 'connected' }),
    'osuApi.beatmap': (request: { md5: string }) => {
      beatmaps.push(request.md5);
      return { beatmapId: 9001, beatmapsetId: 3001, status: 'ranked' };
    },
    'osuApi.user': () => SAMPLE_USER,
    'osuApi.userBest': () => [sampleScore(800, { beatmapId: 1 })],
    'osuApi.pictures': (request: { urls: string[] }) => request.urls.map(() => 'c'.repeat(64)),
    'library.listSkins': () => [],
    'library.listBeatmapSets': () =>
      listsLate && calls.get('library.listBeatmapSets') === 1
        ? []
        : [
            {
              id: TARGET_A.setId,
              difficulties: [
                { filename: 'a.osu', md5: MD5_A },
                { filename: 'b.osu', md5: MD5_B },
              ],
            },
          ],
  };
  const ord: Pick<OrdBridge, 'invoke'> = {
    invoke: async <C extends IpcChannel>(channel: C, request: IpcRequest<C>) => {
      calls.set(channel, (calls.get(channel) ?? 0) + 1);
      if (channel === 'osuApi.leaderboard') {
        const { mods } = request as { mods: string[] };
        await new Promise<void>((resolve) => held.push(resolve));
        const scores = [sampleScore(700, { userId: 77, username: 'Fake Rival', beatmapId: 9001 })];
        return {
          ok: true,
          value: replyOn(channel, { beatmapId: 9001, mods, scores, fetchedAt: 0 }),
        } as IpcResult<never>;
      }
      const answer = answers[channel];
      if (answer === undefined) {
        return { ok: false, error: { code: 'INTERNAL', message: 'not here' } } as IpcResult<never>;
      }
      return { ok: true, value: replyOn(channel, answer(request as never)) } as IpcResult<never>;
    },
  };
  return { ord, calls, beatmaps, held, listings: () => calls.get('library.listBeatmapSets') ?? 0 };
}

/** A replay of the difficulty played, by a made-up player; `beatmapMd5` as given. */
function replayOf(beatmapMd5: string | null): Replay {
  return {
    beatmapMd5,
    playerName: SAMPLE_USER.username,
    score: 0,
    timestamp: 0,
  } as unknown as Replay;
}

/**
 * A playback of `target` (Auto's when `replay` is null) as the player starts one: its widget feed
 * loads with no boards (the studio brings them later), and the session the scenes are made from.
 */
async function playback(target: PlayTarget, replay: Replay | null) {
  const rules = autoRules([]);
  const beatmap = processBeatmap(PARSED, { mods: rules.mods });
  const game = createGame(beatmap, { rules });
  const { events } = recordPlay(
    game,
    framesWithUpdates(autoFrames(beatmap, CURSOR, rules.mods), game.rules.updates),
  );
  const data = { parsed: PARSED, beatmap, backgroundUrl: null } as unknown as PlayData;
  const feed = new WidgetFeed();
  feedWidgets(feed, events, {
    data,
    rules,
    target,
    replay,
    startTime: 0,
    playedAt: 0,
    boards: () => ({ clips: [], thumbnail: [] }),
  });
  await until(() => feed.isSettled, { what: 'the widgets’ sources' });
  const session = {
    get widgetSources() {
      return feed.sources;
    },
    widgetFeed: feed,
    result: game,
  };
  return { feed, session, target, setup: { data, rules, replay } };
}

type Playback = Awaited<ReturnType<typeof playback>>;

/** The studio's scene data cache, made from whichever playback `current` gives (as the studio's is). */
function scenesOf(current: () => Playback) {
  let loads = 0;
  const cache = new PlayScenesCache({
    load: (signal) => {
      loads++;
      const { setup, target, session } = current();
      return loadPlayScenes({
        setup,
        target,
        signal,
        bestScores: true,
        session: () => session as never,
      });
    },
    source: () => current().session,
    board: () => current().feed.boardsVersion,
  });
  return { cache, loads: () => loads };
}

afterEach(() => vi.unstubAllGlobals());

describe('the MD5 the play’s scene data is looked up by', () => {
  it('asks for the library’s listing once while the leaderboards answer one by one', async () => {
    const website = bridge();
    vi.stubGlobal('window', { ord: website.ord });
    const played = await playback(TARGET_A, null);
    const { cache, loads } = scenesOf(() => played);
    expect(await cache.playScenes()).not.toBeNull();
    // The studio brings the clips' boards; their answers come one at a time, and the scene data
    // is made again after each (it shows the play's place on them).
    const ensured = played.feed.ensure(() => ({ clips: QUERIES, thumbnail: [] }));
    await until(() => website.held.length === 4, { what: 'the four leaderboard requests' });
    await cache.playScenes();
    while (website.held.length > 0) {
      const version = played.feed.boardsVersion;
      website.held.shift()!();
      await until(() => played.feed.boardsVersion !== version, { what: 'the board’s answer' });
      expect(await cache.playScenes()).not.toBeNull();
    }
    await ensured;
    await cache.playScenes();
    expect(loads()).toBeGreaterThanOrEqual(5);
    expect(website.calls.get('osuApi.leaderboard')).toBe(4);
    expect(website.listings()).toBe(1);
    // Every scene data was made for the difficulty played.
    expect(new Set(website.beatmaps)).toEqual(new Set([MD5_A]));
    cache.destroy();
  });

  it('looks the difficulty up again when the beatmap played changes', async () => {
    const website = bridge();
    vi.stubGlobal('window', { ord: website.ord });
    let played = await playback(TARGET_A, null);
    const { cache } = scenesOf(() => played);
    expect(await cache.playScenes()).not.toBeNull();
    expect(website.listings()).toBe(1);
    expect(website.beatmaps.at(-1)).toBe(MD5_A);
    played = await playback(TARGET_B, null);
    expect(await cache.playScenes()).not.toBeNull();
    expect(website.listings()).toBe(2);
    expect(website.beatmaps.at(-1)).toBe(MD5_B);
    // Scenes of a difficulty the playback did not look up are not given the playback's MD5.
    played = { ...played, target: TARGET_A, session: { ...played.session } };
    expect(await cache.playScenes()).not.toBeNull();
    expect(website.listings()).toBe(3);
    expect(website.beatmaps.at(-1)).toBe(MD5_A);
    cache.destroy();
  });

  it('looks the difficulty up again when the replay played changes', async () => {
    const website = bridge();
    vi.stubGlobal('window', { ord: website.ord });
    let played = await playback(TARGET_A, null);
    const { cache } = scenesOf(() => played);
    expect(await cache.playScenes()).not.toBeNull();
    expect(website.listings()).toBe(1);
    // A replay that names its difficulty's MD5 is looked up by it, not by what Auto's had.
    played = await playback(TARGET_A, replayOf(MD5_REPLAY));
    expect(await cache.playScenes()).not.toBeNull();
    expect(website.listings()).toBe(1);
    expect(website.beatmaps.at(-1)).toBe(MD5_REPLAY);
    // A replay of the same difficulty that names none is looked up in the library again.
    played = await playback(TARGET_A, replayOf(null));
    expect(await cache.playScenes()).not.toBeNull();
    expect(website.listings()).toBe(2);
    expect(website.beatmaps.at(-1)).toBe(MD5_A);
    cache.destroy();
  });

  it('looks again when the playback’s lookup found nothing', async () => {
    const website = bridge(true);
    vi.stubGlobal('window', { ord: website.ord });
    const played = await playback(TARGET_A, null);
    const { cache } = scenesOf(() => played);
    expect(await cache.playScenes()).not.toBeNull();
    expect(website.listings()).toBe(2);
    expect(website.beatmaps.at(-1)).toBe(MD5_A);
    cache.destroy();
  });

  it('looks the difficulty up itself when the session has no widget feed', async () => {
    const website = bridge();
    vi.stubGlobal('window', { ord: website.ord });
    const played = await playback(TARGET_A, null);
    const alone = {
      ...played,
      session: { ...played.session, widgetFeed: null },
    } as unknown as Playback;
    const { cache } = scenesOf(() => alone);
    expect(await cache.playScenes()).not.toBeNull();
    expect(website.listings()).toBe(2);
    expect(website.beatmaps.at(-1)).toBe(MD5_A);
    cache.destroy();
  });
});

describe('scene data whose sources are slow', () => {
  const HOUR = 3_600_000;

  /**
   * A playback whose widgets have loaded once `settled` says so, of the times they were looked at;
   * each look at the clock is an hour later.
   */
  async function slow(settled: (looks: number) => boolean, hasSources = true) {
    vi.stubGlobal('window', { ord: bridge().ord });
    const played = await playback(TARGET_A, null);
    let looks = 0;
    const widgetFeed = {
      get isSettled() {
        return settled(++looks);
      },
      md5Of: async () => MD5_A,
      beatmapOf: async () => null,
      topPlays: async () => null,
    };
    const widgetSources = hasSources ? played.feed.sources : null;
    let now = 0;
    vi.spyOn(performance, 'now').mockImplementation(() => (now += HOUR));
    return {
      ...played,
      session: { ...played.session, widgetFeed, widgetSources },
    } as unknown as Playback;
  }
  afterEach(() => vi.restoreAllMocks());

  it('is made when they arrive, however long that took', async () => {
    const played = await slow((looks) => looks > 3);
    const { cache, loads } = scenesOf(() => played);
    const made = await cache.playScenes();
    expect(made).not.toBeNull();
    expect(await cache.playScenes()).toBe(made);
    expect(loads()).toBe(1);
    cache.destroy();
  });

  it('is not made for a studio that closed meanwhile', async () => {
    const played = await slow((looks) => {
      if (looks === 2) cache.destroy();
      return looks > 2;
    });
    const { cache } = scenesOf(() => played);
    expect(await cache.playScenes()).toBeNull();
  });

  it('fails at once when the playback has none', async () => {
    const played = await slow(() => true, false);
    const { cache, loads } = scenesOf(() => played);
    expect(await cache.playScenes()).toBeNull();
    expect(await cache.playScenes()).toBeNull();
    expect(loads()).toBe(1);
    cache.destroy();
  });

  it('is waited for only so long by a thumbnail', async () => {
    const never = await slow(() => false);
    expect(await sourcesInTime(() => never.session as never)).toBe(false);
    vi.restoreAllMocks();
    const soon = await slow((looks) => looks > 1);
    vi.spyOn(performance, 'now').mockReturnValue(0);
    expect(await sourcesInTime(() => soon.session as never)).toBe(true);
  });
});
