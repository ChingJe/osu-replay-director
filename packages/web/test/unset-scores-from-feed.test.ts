/**
 * The leaderboard nobody chose a source for while the credentials of the osu! API come and go
 * around a playback that loads: what the feed draws, and what a job made of it carries. Every name
 * and number is made up.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BUILTIN_STYLES, boardQueryOf, createRules, parseBeatmap, processBeatmap } from '@ord/core';
import type { OrdBridge, OsuApiState, Replay, ReplayInfo } from '@ord/core';
import { osuFile } from '../../../test-support/osu-file.ts';
import { SAMPLE_USER, sampleScore } from '../../../test-support/scene-data.ts';
import { until, untilTurns } from '../../../test-support/timing.ts';
import { replyOn } from '../../../test-support/website-answer.ts';
import { previewJobOnline } from '../src/export/play-online.ts';
import { feedWidgets } from '../src/playback/feed-widgets.ts';
import type { PlayData } from '../src/playback/load.ts';
import { WidgetFeed } from '../src/playback/widget-sources.ts';
import { WebsiteStatus } from '../src/project/website-status.ts';
import { clipBoards } from './clip-boards.ts';
import { newTimeline } from './project-fixtures.ts';

const MD5 = 'abcdef0123456789'.repeat(2);
const UNSET = boardQueryOf(BUILTIN_STYLES, {
  shape: 'horizontal',
  type: 'leaderboard',
  styleId: 'builtin:leaderboard.classic',
  options: {},
});
const REPLAY = {
  id: `imported:${'2'.padStart(32, '0')}`,
  fileName: '2.osr',
  beatmapMd5: MD5,
  playerName: 'Local player',
  client: 'stable',
  version: 20_250_000,
  mods: [],
  timestamp: 0,
  counts: { n300: 1, n100: 0, n50: 0, geki: 0, katu: 0, miss: 0 },
  score: 500,
  maxCombo: 1,
  perfect: true,
  pp: 5,
} as ReplayInfo;
const RIVAL = sampleScore(700, { userId: 77, username: 'Website player', beatmapId: 9001 });

/** The application at `first`; the answers of `held` channels wait for `release`. */
function application(first: OsuApiState, held: readonly string[] = []) {
  const app = { state: first, release: (): void => {} };
  const gate = new Promise<void>((resolve) => (app.release = resolve));
  let tell = (_: { state: OsuApiState }): void => {};
  const answers: Record<string, (request: never) => unknown> = {
    'osuApi.status': () => ({ state: app.state }),
    'osuApi.beatmap': () => ({ beatmapId: 9001, beatmapsetId: 3001, status: 'ranked' }),
    'osuApi.leaderboard': () => ({ beatmapId: 9001, mods: [], scores: [RIVAL] }),
    'osuApi.user': () => SAMPLE_USER,
    'osuApi.userBest': () => [],
    'osuApi.pictures': ({ urls }: { urls: string[] }) => urls.map(() => null),
    'library.listSkins': () => [],
    'library.listReplays': () => [REPLAY],
  };
  const invoke = async (channel: string, request: never) => {
    const value = answers[channel]?.(request);
    if (held.includes(channel)) await gate;
    return value === undefined
      ? { ok: false, error: { code: 'INTERNAL', message: 'not here' } }
      : { ok: true, value: replyOn(channel as never, value) };
  };
  const on = (event: string, listener: typeof tell) => {
    if (event === 'osuApi.changed') tell = listener;
    return () => {};
  };
  vi.stubGlobal('window', { ord: { invoke, on } as unknown as OrdBridge });
  return {
    release: () => app.release(),
    becomes: (state: OsuApiState) => {
      app.state = state;
      tell({ state });
    },
  };
}

/** A studio whose playback is loading. */
function open() {
  const parsed = parseBeatmap(osuFile({ hitObjects: ['100,100,1000,1,0'] }), 'stable');
  const feed = new WidgetFeed();
  const status = new WebsiteStatus({
    feed: () => feed,
    others: () => [],
    playerName: () => 'someone',
    keeps: () => false,
    drawsPlace: () => undefined,
    hidesUnset: () => false,
    openApiSettings: () => {},
  });
  feedWidgets(feed, [], {
    data: { parsed, beatmap: processBeatmap(parsed, { mods: [] }) } as PlayData,
    rules: createRules({ client: 'stable', mods: [] }),
    target: { setId: 'imported:set', filename: 'a.osu', skinId: 'builtin:clean' },
    replay: { beatmapMd5: MD5, playerName: 'someone' } as Replay,
    startTime: 0,
    playedAt: 0,
    boards: clipBoards([UNSET]),
  });
  status.follow();
  return { feed, status };
}

const names = (feed: WidgetFeed): string[] | null =>
  feed.rowsOf(UNSET)?.map((entry) => entry.row.username) ?? null;

async function jobOf(feed: WidgetFeed) {
  const made = await previewJobOnline(feed, {
    waiting: () => {},
    open: () => true,
    timeline: newTimeline(),
    cardPlaces: () => undefined,
  });
  if (typeof made === 'string') throw new Error(made);
  return made;
}

afterEach(() => vi.unstubAllGlobals());

describe('a leaderboard nobody chose a source for, in a playback', () => {
  it('lists the library’s replays, and the website’s scores once credentials are stored', async () => {
    const app = application('notConfigured');
    const { feed, status } = open();
    await feed.settled;
    expect(names(feed)).toEqual(['Local player']);
    expect(status.unsetScoresFrom).toBe('local');
    app.becomes('connected');
    expect(status.unsetScoresFrom).toBe('osuWebsite');
    await until(() => names(feed)?.includes('Website player') === true);
    expect(names(feed)).toEqual(['Website player']);
    expect((await jobOf(feed)).unsetScoresFrom).toBe('osuWebsite');
  });

  it('reads the library’s replays when the credentials are taken away', async () => {
    const app = application('connected');
    const { feed, status } = open();
    await feed.settled;
    expect(names(feed)).toEqual(['Website player']);
    app.becomes('notConfigured');
    await until(() => names(feed)?.includes('Local player') === true);
    expect(names(feed)).toEqual(['Local player']);
    expect(status.unsetScoresFrom).toBe('local');
    const job = await jobOf(feed);
    expect(job.unsetScoresFrom).toBe('local');
    expect(job.local?.rows.map((row) => row.name)).toEqual(['Local player']);
  });

  it.each([
    ['the state of the API', ['osuApi.status']],
    ['the library’s replays', ['library.listReplays']],
    ['the website’s difficulty', ['osuApi.beatmap']],
  ])('ends on the website’s when credentials come before %s does', async (_, held) => {
    const app = application('notConfigured', held);
    const { feed, status } = open();
    await untilTurns(() => feed.website !== null);
    app.becomes('connected');
    app.release();
    await until(() => names(feed)?.includes('Website player') === true);
    expect(names(feed)).toEqual(['Website player']);
    expect(status.unsetScoresFrom).toBe('osuWebsite');
  });

  it.each([
    ['the player’s profile', ['osuApi.user']],
    ['the website’s difficulty', ['osuApi.beatmap']],
    ['the website’s scores', ['osuApi.leaderboard']],
  ])('ends on the library’s when credentials are taken away before %s come', async (_, held) => {
    const app = application('connected', held);
    const { feed, status } = open();
    await untilTurns(() => feed.website?.unsetScoresFrom === 'osuWebsite');
    app.becomes('notConfigured');
    app.release();
    await until(() => names(feed)?.includes('Local player') === true);
    expect(names(feed)).toEqual(['Local player']);
    expect(status.unsetScoresFrom).toBe('local');
    expect(feed.leaderboardAsked({ clips: [UNSET], thumbnail: [] })).toBe(true);
  });

  it('gives a job under way the source of the moment it was asked, whole', async () => {
    const app = application('notConfigured');
    const { feed } = open();
    await feed.settled;
    const making = jobOf(feed);
    app.becomes('connected');
    const job = await making;
    const listed = job.local === null ? 'osuWebsite' : 'local';
    expect(job.unsetScoresFrom).toBe(listed);
  });
});
