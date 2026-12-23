/**
 * What the osu! API client keeps of the website is drawn although the last try failed: the state
 * is then `unreachable` or `invalidCredentials`, and the playback, the studio's scenes and a job
 * made on the command line still ask for it. Every name and number is made up.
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
  IpcChannel,
  IpcRequest,
  IpcResult,
  NormalizedAutoCursor,
  OrdBridge,
  OsuApiState,
  Replay,
} from '@ord/core';
import { replyOn } from '../../../test-support/website-answer.ts';
import { osuFile } from '../../../test-support/osu-file.ts';
import { SAMPLE_USER, sampleScore } from '../../../test-support/scene-data.ts';
import type { ExportPlay } from '../src/export/export-play.ts';
import { replayOnline } from '../src/export/replay-online.ts';
import { autoFrames } from '../src/playback/auto-frames.ts';
import { autoRules } from '../src/playback/auto-play.ts';
import type { PlayData, PlayTarget } from '../src/playback/load.ts';
import { WidgetFeed, feedWidgets } from '../src/playback/widget-sources.ts';
import { loadPlayScenes } from '../src/studio/preview/play-scenes.ts';
import { clipBoards } from './clip-boards.ts';
import { newTimeline } from './project-fixtures.ts';

const MD5 = 'a'.repeat(32);
const TARGET: PlayTarget = { setId: 'imported:set', filename: 'a.osu', skinId: 'builtin:clean' };
const RIVAL = sampleScore(700, { userId: 77, username: 'Player two', beatmapId: 9001 });
const CURSOR = {
  style: 'lazer',
  keys: 'single',
  seed: 1,
  tuning: NATURAL_TUNING_DEFAULTS,
} as unknown as NormalizedAutoCursor;

/** The website cannot be asked, as `state` says; the API client has its earlier answers. */
function keptOnly(state: OsuApiState | null): Pick<OrdBridge, 'invoke'> {
  const answers: Partial<Record<IpcChannel, unknown>> = {
    ...(state === null ? {} : { 'osuApi.status': { state } }),
    'osuApi.beatmap': { beatmapId: 9001, beatmapsetId: 3001, status: 'ranked' },
    'osuApi.cachedLeaderboard': { beatmapId: 9001, mods: [], scores: [RIVAL], fetchedAt: 0 },
    'osuApi.user': SAMPLE_USER,
    'osuApi.userBest': [sampleScore(800, { beatmapId: 1 })],
    'osuApi.pictures': [],
    'library.listSkins': [],
    'library.listReplays': [
      { id: 'imported:r1', playerName: SAMPLE_USER.username, mods: [], client: 'lazer' },
    ],
  };
  return {
    invoke: async <C extends IpcChannel>(channel: C, _request: IpcRequest<C>) =>
      (channel in answers
        ? { ok: true, value: replyOn(channel, answers[channel]) }
        : { ok: false, error: { code: 'API_UNREACHABLE', message: 'x' } }) as IpcResult<never>,
  };
}

/** A settled playback of a replay by the made-up player. */
async function playback() {
  const parsed = parseBeatmap(osuFile({ hitObjects: ['100,100,1000,1,0'] }), 'stable');
  const rules = autoRules([]);
  const beatmap = processBeatmap(parsed, { mods: rules.mods });
  const game = createGame(beatmap, { rules });
  const { events } = recordPlay(
    game,
    framesWithUpdates(autoFrames(beatmap, CURSOR, rules.mods), game.rules.updates),
  );
  const data = { parsed, beatmap, backgroundUrl: null } as unknown as PlayData;
  const replay = {
    beatmapMd5: MD5,
    playerName: SAMPLE_USER.username,
    score: 0,
    timestamp: 0,
  } as unknown as Replay;
  const feed = new WidgetFeed();
  feedWidgets(feed, events, {
    data,
    rules,
    target: TARGET,
    replay,
    startTime: 0,
    playedAt: 0,
    boards: clipBoards([DEFAULT_BOARD_QUERY]),
  });
  await feed.settled;
  return { feed, setup: { data, rules, replay }, result: game };
}

async function scenesOf(played: Awaited<ReturnType<typeof playback>>) {
  const session = {
    widgetSources: played.feed.sources,
    widgetFeed: played.feed,
    result: played.result,
  };
  return loadPlayScenes({
    setup: played.setup,
    target: TARGET,
    signal: new AbortController().signal,
    session: () => session as never,
  });
}

/** The data of a job made on the command line, of a time line without cards. */
async function jobData() {
  const whole = newTimeline();
  const timeline = {
    ...whole,
    video: whole.video.map((track) => ({
      ...track,
      clips: track.clips.filter((clip) => clip.kind !== 'scene' && clip.kind !== 'fail'),
    })),
  };
  // Without a card nothing of the play is read.
  const played = null as unknown as ExportPlay;
  return replayOnline('imported:r1', { setId: TARGET.setId, md5: MD5 }, timeline, played);
}

afterEach(() => vi.unstubAllGlobals());

describe.each(['unreachable', 'invalidCredentials', 'connected'] as const)(
  'the website’s data that is kept, while the osu! API is %s',
  (state) => {
    it('is drawn by the playback', async () => {
      vi.stubGlobal('window', { ord: keptOnly(state) });
      const { feed } = await playback();
      expect(feed.sources?.boards(DEFAULT_BOARD_QUERY)?.scores).toEqual([RIVAL]);
      expect(feed.sources?.player).toEqual(SAMPLE_USER);
    });

    it('is in the scenes of the studio', async () => {
      vi.stubGlobal('window', { ord: keptOnly('connected') });
      const played = await playback();
      vi.stubGlobal('window', { ord: keptOnly(state) });
      const scenes = await scenesOf(played);
      expect(scenes?.data.online?.topPlays.length).toBeGreaterThan(0);
    });

    it('is kept by a job made on the command line', async () => {
      vi.stubGlobal('window', { ord: keptOnly(state) });
      const { online } = await jobData();
      expect(online.beatmap?.beatmapId).toBe(9001);
      expect(online.player).toEqual(SAMPLE_USER);
      expect(online.boards.map((board) => board.scores)).toEqual([[RIVAL]]);
    });
  },
);

describe.each(['notConfigured', 'keychainUnavailable', 'newerFile', null] as const)(
  'no data of the website, while the osu! API is %s',
  (state) => {
    it('is asked for by the playback or a job', async () => {
      vi.stubGlobal('window', { ord: keptOnly(state) });
      const { feed } = await playback();
      expect(feed.sources?.boards(DEFAULT_BOARD_QUERY)).toBeNull();
      expect(feed.sources?.player).toBeNull();
      const { online } = await jobData();
      expect(online).toMatchObject({ beatmap: null, player: null });
    });
  },
);
