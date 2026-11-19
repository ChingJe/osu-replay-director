/**
 * What a typical play asks of the osu! API (`test-support/online-flow.ts`): the questions the
 * playback's widgets, the scenes, an export and a thumbnail of another replay ask, each counted
 * once (the API client answers the same question again from its cache), are exactly the flow's;
 * the profile pictures of the player and the 50 players of the leaderboard are asked for once,
 * in one request of the image downloads, and the export asks nothing at all (its job keeps what
 * the website told the preview).
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  BUILTIN_LAYOUT_PRESETS,
  BUILTIN_STYLES,
  applyBuiltinLayoutPreset,
  checkExportJob,
  createRules,
  parseBeatmap,
  processBeatmap,
} from '@ord/core';
import type {
  ExportJob,
  ExportSource,
  Replay,
  IpcChannel,
  IpcRequest,
  IpcResult,
  OrdBridge,
  OsuScore,
  OsuUser,
  ReplayInfo,
} from '@ord/core';
import {
  FLOW_BEATMAP_ID,
  FLOW_MD5,
  FLOW_PLAYER,
  FLOW_QUESTIONS,
  flowAvatarUrl,
  flowRivalIds,
} from '../../../test-support/online-flow.ts';
import { osuFile } from '../../../test-support/osu-file.ts';
import { sampleScore } from '../../../test-support/scene-data.ts';
import { buildExportJob } from '../src/export/build-job.ts';
import { previewOnline } from '../src/export/job-online.ts';
import type { PlayData } from '../src/playback/load.ts';
import { DEFAULT_LEADERBOARD_QUERY, askThrough } from '../src/playback/online-play.ts';
import type { ProjectVideo } from '../src/playback/video-look.ts';
import { WidgetFeed, feedWidgets, loadWidgetSources } from '../src/playback/widget-sources.ts';
import type { WidgetSourceInput } from '../src/playback/widget-sources.ts';
import { DEFAULT_PREFS } from '../src/prefs/prefs.ts';
import { loadSceneOnline } from '../src/scenes/scene-sources.ts';
import { loadReplayOnline } from '../src/thumbnail/replay-online.ts';
import { newTimeline } from './project-fixtures.ts';

const PLAYER: OsuUser = {
  ...FLOW_PLAYER,
  countryCode: null,
  avatarUrl: flowAvatarUrl(FLOW_PLAYER.userId),
  globalRank: 1000,
  countryRank: 10,
  pp: 5000,
  accuracy: 0.98,
  playCount: 1,
  playTimeSeconds: 1,
  level: 100,
  badges: 0,
  monthlyPlayCounts: [],
  fetchedAt: 0,
};

const BOARD: OsuScore[] = flowRivalIds().map((userId, index) => {
  const score = sampleScore(500 - index, {
    beatmapId: FLOW_BEATMAP_ID,
    userId,
    username: `Fake Rival ${index + 1}`,
  });
  return { ...score, user: { ...score.user, avatarUrl: flowAvatarUrl(userId) } };
});

/** The picture kept for an address: a made-up hash of it. */
function pictureOf(url: string): string {
  return [...url]
    .reduce((hash, char) => (hash * 31 + char.charCodeAt(0)) >>> 0, 7)
    .toString(16)
    .padStart(8, '0')
    .repeat(8);
}

const ANSWERS: Partial<Record<IpcChannel, (request: never) => unknown>> = {
  'osuApi.status': () => ({ state: 'connected' }),
  'osuApi.beatmap': () => ({
    beatmapId: FLOW_BEATMAP_ID,
    beatmapsetId: 8000001,
    md5: FLOW_MD5,
    version: 'Fixture Insane',
    title: 'Placeholder Song',
    artist: 'Placeholder Artist',
    creator: 'Fixture Mapper',
    status: 'ranked',
    maxCombo: 812,
    playCount: 10,
    passCount: 5,
    favouriteCount: 1,
    rankedDate: 0,
  }),
  'osuApi.leaderboard': () => ({
    beatmapId: FLOW_BEATMAP_ID,
    mods: [],
    scores: BOARD,
    fetchedAt: 0,
  }),
  'osuApi.user': () => PLAYER,
  'osuApi.userBest': () => [],
  'osuApi.avatars': (request: { urls: string[] }) => request.urls.map(pictureOf),
};

/** A bridge answering the API's channels with the flow's data (others fail); it logs the calls. */
function flowBridge() {
  const calls: { channel: IpcChannel; request: unknown }[] = [];
  const bridge: Pick<OrdBridge, 'invoke'> = {
    invoke: async <C extends IpcChannel>(channel: C, request: IpcRequest<C>) => {
      calls.push({ channel, request });
      const answer = ANSWERS[channel];
      if (answer === undefined) {
        return { ok: false, error: { code: 'INTERNAL', message: 'not here' } } as IpcResult<never>;
      }
      return { ok: true, value: answer(request as never) } as IpcResult<never>;
    },
  };
  return { bridge, calls };
}

const PARSED = parseBeatmap(osuFile({ hitObjects: ['100,100,1000,1,0'] }));
const RULES = createRules({ client: 'stable', mods: [] });

/** The player's playback of the play: its widgets' data, asked as the player asks it. */
async function preview(): Promise<WidgetFeed> {
  const fed = new WidgetFeed();
  feedWidgets(fed, [], {
    data: { parsed: PARSED, beatmap: processBeatmap(PARSED, { mods: [] }) } as PlayData,
    rules: RULES,
    target: { setId: 'imported:set', filename: 'a.osu', skinId: 'builtin:clean' },
    replay: { beatmapMd5: FLOW_MD5, playerName: FLOW_PLAYER.username } as Replay,
    startTime: 0,
    playedAt: 0,
  });
  await fed.settled;
  return fed;
}

/** The export's widgets, from its job's online data (as `loadExport` reads them). */
function exportInput(bridge: Pick<OrdBridge, 'invoke'>, job: ExportJob): WidgetSourceInput {
  return {
    bridge,
    beatmapKey: { setId: 'imported:set', md5: FLOW_MD5 },
    parsed: PARSED,
    beatmap: processBeatmap(PARSED, { mods: [] }),
    client: 'stable',
    mods: RULES.mods,
    clockRate: 1,
    introStart: 0,
    events: [],
    playerName: FLOW_PLAYER.username,
    playedAt: null,
    utcOffset: null,
    skinName: 'Skin',
    online: job.online!,
    performance: false,
  };
}

/** A project in the Showcase look (its leaderboard draws every player's picture), with scenes. */
function showcase(): ProjectVideo {
  const preset = BUILTIN_LAYOUT_PRESETS.find((entry) => entry.id === 'builtin:showcase')!;
  const applied = applyBuiltinLayoutPreset(preset, BUILTIN_STYLES);
  return {
    layout: applied.layout,
    theme: applied.theme,
    scenes: applied.scenes,
    timeline: newTimeline(applied.layout),
  } as unknown as ProjectVideo;
}

/** A play from 1 s to 61 s. */
const _FACTS = {
  play: { start: 1000, end: 61_000, failTime: null, clockRate: 1 },
  previewTime: 30_000,
  songLength: 120_000,
  appears: {},
};

const SOURCE: ExportSource = {
  kind: 'replay',
  replayId: 'imported:r1',
  beatmap: { setId: 'imported:set', md5: FLOW_MD5 },
  utcOffset: null,
};

/** Another replay of the player on the beatmap, which the leaderboard does not list. */
const OTHER_REPLAY = {
  playerName: FLOW_PLAYER.username,
  counts: { n300: 100, n100: 0, n50: 0, geki: 0, katu: 0, miss: 0 },
  maxCombo: 100,
} as ReplayInfo;

afterEach(() => vi.unstubAllGlobals());

describe('the API requests of a typical play', () => {
  it('ask each of the flow’s questions, the pictures once, and the export nothing', async () => {
    const { bridge, calls } = flowBridge();
    vi.stubGlobal('window', { ord: bridge });
    // The playback's widgets, and its scenes from them.
    const fed = await preview();
    await loadSceneOnline(fed.sources!, FLOW_MD5, true);
    // A job of the play, made once its online data has settled.
    const project = showcase();
    const online = await previewOnline(askThrough(bridge), fed, project.timeline!, {
      waiting: () => {},
      open: () => true,
      leaderboard: DEFAULT_LEADERBOARD_QUERY,
    });
    if (online === 'loading' || online === 'closed') throw new Error('not settled');
    const job = buildExportJob({
      source: SOURCE,
      prefs: DEFAULT_PREFS,
      project: { ...project, timeline: project.timeline! },
      online,
    });
    expect(checkExportJob(job)).toBeNull();
    // The export: from the job alone.
    const before = calls.length;
    const exported = await loadWidgetSources(exportInput(bridge, job));
    const exportCalls = calls.slice(before);
    // A thumbnail of another replay of the player on the beatmap (its `.osu` gives the id).
    await loadReplayOnline(OTHER_REPLAY, FLOW_MD5, FLOW_BEATMAP_ID);

    const questions = new Map(
      calls
        .filter((call) => call.channel !== 'osuApi.status' && call.channel !== 'osuApi.avatars')
        .filter((call) => call.channel.startsWith('osuApi.'))
        // What was kept, read without a request.
        .filter((call) => (call.request as { cachedOnly?: boolean }).cachedOnly !== true)
        .map((call) => [JSON.stringify([call.channel, call.request]), call]),
    );
    expect([...questions.keys()].sort()).toEqual(
      FLOW_QUESTIONS.map((question) => JSON.stringify(question)).sort(),
    );

    const downloads = calls.filter((call) => call.channel === 'osuApi.avatars');
    // The preview's (the player and the leaderboard's 50) and the thumbnail's (the player).
    expect(downloads).toHaveLength(2);
    const [all] = downloads.map((call) => (call.request as { urls: string[] }).urls);
    expect(new Set(all)).toEqual(
      new Set([FLOW_PLAYER.userId, ...flowRivalIds()].map(flowAvatarUrl)),
    );
    expect(exportCalls.map((call) => call.channel).filter((c) => c.startsWith('osuApi.'))).toEqual(
      [],
    );
    expect(exported.avatars).toEqual(fed.sources!.avatars);
    expect(exported.leaderboard).toEqual(fed.sources!.leaderboard);
    expect(fed.sources!.avatars).toHaveLength(51);
  });
});
