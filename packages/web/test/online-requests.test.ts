/**
 * What a typical play asks of the osu! API (`test-support/online-flow.ts`): the questions the
 * playback's widgets, the scenes, and an export ask, each counted
 * once (the API client answers the same question again from its cache), are exactly the flow's;
 * the profile pictures of the player and the 100 players of the leaderboard are asked for once,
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
  ReadTerms,
} from '@ord/core';
import { replyOn } from '../../../test-support/website-answer.ts';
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
import { buildSceneData } from '../src/scenes/build-scene-data.ts';
import { previewOnline } from '../src/export/job-online.ts';
import { previewJobOnline } from '../src/export/play-online.ts';
import type { PlayData } from '../src/playback/load.ts';
import { DEFAULT_BOARD_QUERY } from '@ord/core';
import { BoardPool } from '../src/playback/board-pool.ts';
import { askThrough } from '../src/playback/online-play.ts';
import type { ProjectVideo } from '../src/playback/video-look.ts';
import { loadWidgetSources } from '../src/playback/widget-load.ts';
import type { WidgetSourceInput } from '../src/playback/widget-load.ts';
import { feedWidgets } from '../src/playback/feed-widgets.ts';
import { WidgetFeed } from '../src/playback/widget-sources.ts';
import { DEFAULT_PREFS } from '../src/prefs/prefs.ts';
import { loadSceneOnline } from '../src/scenes/scene-sources.ts';
import { SKIN_LOOK, newTimeline } from './project-fixtures.ts';
import { clipBoards } from './clip-boards.ts';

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
  badgeList: [],
  coverUrl: null,
  countryName: null,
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
  'osuApi.pictures': (request: { urls: string[] }) => request.urls.map(pictureOf),
};

/**
 * A bridge answering the API's channels with the flow's data (others fail); it logs the calls.
 * `answers` replace the flow's own for some channels.
 */
function flowBridge(answers: typeof ANSWERS = {}) {
  const calls: { channel: IpcChannel; request: unknown }[] = [];
  const bridge: Pick<OrdBridge, 'invoke'> = {
    invoke: async <C extends IpcChannel>(channel: C, request: IpcRequest<C>) => {
      calls.push({ channel, request });
      const answer = answers[channel] ?? ANSWERS[channel];
      if (answer === undefined) {
        return { ok: false, error: { code: 'INTERNAL', message: 'not here' } } as IpcResult<never>;
      }
      return { ok: true, value: replyOn(channel, answer(request as never)) } as IpcResult<never>;
    },
  };
  return { bridge, calls };
}

const PARSED = parseBeatmap(osuFile({ hitObjects: ['100,100,1000,1,0'] }), 'stable');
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
    boards: clipBoards([DEFAULT_BOARD_QUERY]),
  });
  await fed.settled;
  return fed;
}

/** The export's widgets, from its job's online data (as `loadExport` reads them). */
function exportInput(bridge: Pick<OrdBridge, 'invoke'>, job: ExportJob): WidgetSourceInput {
  const boards = new BoardPool(job.online.beatmap, [], 'stable');
  boards.seed(job.online.boards);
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
    boards,
  };
}

/** A project in the Showcase look (its leaderboard draws every player's picture), with scenes. */
function showcase(): ProjectVideo {
  const preset = BUILTIN_LAYOUT_PRESETS.find((entry) => entry.id === 'builtin:showcase')!;
  const applied = applyBuiltinLayoutPreset(preset, BUILTIN_STYLES);
  return {
    scenes: applied.scenes,
    timeline: newTimeline(applied.tracks),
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
  skipIntro: true,
};

afterEach(() => vi.unstubAllGlobals());

describe('the API requests of a typical play', () => {
  it('ask each of the flow’s questions, and the export nothing', async () => {
    const { bridge, calls } = flowBridge();
    vi.stubGlobal('window', { ord: bridge });
    // The playback's widgets, and its scenes from them.
    const fed = await preview();
    await loadSceneOnline(fed.sources!, fed, FLOW_MD5, true);
    // A job of the play, made once its online data has settled.
    const project = showcase();
    const told = await previewJobOnline(fed, {
      waiting: () => {},
      open: () => true,
      timeline: project.timeline!,
      cardPlaces: () => undefined,
    });
    if (typeof told === 'string') throw new Error('not settled');
    const { online } = told;
    const job = buildExportJob({
      source: SOURCE,
      prefs: DEFAULT_PREFS,
      project: { ...project, ...SKIN_LOOK, timeline: project.timeline! },
      online,
    });
    expect(checkExportJob(job)).toBeNull();
    // The export: from the job alone.
    const before = calls.length;
    const exported = await loadWidgetSources(exportInput(bridge, job));
    const exportCalls = calls.slice(before);

    const questions = new Map(
      calls
        .filter((call) => call.channel !== 'osuApi.status' && call.channel !== 'osuApi.pictures')
        .filter((call) => call.channel.startsWith('osuApi.'))
        .map((call) => {
          const { allowExpired, withinMs: _, ...question } = call.request as ReadTerms;
          expect(allowExpired).toBe(true);
          return [JSON.stringify([call.channel, question]), call];
        }),
    );
    expect([...questions.keys()].sort()).toEqual(
      FLOW_QUESTIONS.map((question) => JSON.stringify(question)).sort(),
    );

    const downloads = calls.filter((call) => call.channel === 'osuApi.pictures');
    // The preview's and the job's, which has those it kept: the player and the leaderboard's 100.
    expect(downloads).toHaveLength(2);
    for (const { request } of downloads) {
      expect(new Set((request as { urls: string[] }).urls)).toEqual(
        new Set([FLOW_PLAYER.userId, ...flowRivalIds()].map(flowAvatarUrl)),
      );
    }
    expect(exportCalls.map((call) => call.channel).filter((c) => c.startsWith('osuApi.'))).toEqual(
      [],
    );
    expect(exported.avatars).toEqual(fed.sources!.avatars);
    expect(exported.boards(DEFAULT_BOARD_QUERY)).toEqual(fed.sources!.boards(DEFAULT_BOARD_QUERY));
    expect(fed.sources!.avatars).toHaveLength(101);
  });
});

describe('the pictures of a play’s scenes', () => {
  const COVER = 'https://assets.ppy.sh/user-profile-covers/7/example.jpeg';
  const badge = (n: number) => `https://assets.ppy.sh/profile-badges/b${n}@2x.png`;
  const mapCover = (n: number) => `https://assets.ppy.sh/beatmaps/${100 + n}/covers/card.jpg`;
  const WITH_PICTURES: OsuUser = {
    ...PLAYER,
    coverUrl: COVER,
    badges: 12,
    badgeList: Array.from({ length: 8 }, (_, n) => ({ imageUrl: badge(n), description: `b${n}` })),
  };
  /** Twelve best scores, 600pp down by ten, each with the cover of its beatmap. */
  const BEST: OsuScore[] = Array.from({ length: 12 }, (_, n) => ({
    ...sampleScore(600 - n * 10, { beatmapId: 5000 + n }),
    beatmap: { title: `T${n}`, version: 'V', coverUrl: mapCover(n) },
  }));
  const answers = (): typeof ANSWERS => ({
    'osuApi.user': () => WITH_PICTURES,
    'osuApi.userBest': () => BEST,
    // The cover of beatmap 4 cannot be had.
    'osuApi.pictures': (request: { urls: string[] }) =>
      request.urls.map((url) => (url === mapCover(4) ? null : pictureOf(url))),
  });

  async function jobFor(play: { pp: number | null; failed: boolean } | null) {
    const { bridge, calls } = flowBridge(answers());
    vi.stubGlobal('window', { ord: bridge });
    const fed = await preview();
    const project = showcase();
    const online = await previewOnline(askThrough(bridge), fed, project.timeline!, {
      waiting: () => {},
      open: () => true,
      boards: () => [DEFAULT_BOARD_QUERY],
      ...(play === null ? {} : { play: () => ({ ...play, mods: [], client: 'lazer' as const }) }),
    });
    if (online === 'loading' || online === 'closed') throw new Error('not settled');
    const job = buildExportJob({
      source: SOURCE,
      prefs: DEFAULT_PREFS,
      project: { ...project, ...SKIN_LOOK, timeline: project.timeline! },
      online,
    });
    return { job, calls, fed };
  }

  const urlsOf = (job: ExportJob): string[] => job.online!.pictures.map((picture) => picture.url);

  it('are kept by the job: the cover, the badges and the covers in view of the best scores', async () => {
    // 545pp takes the place after the 550pp score (index 6): 13 rows, three above it in view.
    const { job } = await jobFor({ pp: 545, failed: false });
    expect(checkExportJob(job)).toBeNull();
    // Places 3 to 11 are in view (index 3 to 10 of the scores: this play is the place 6), the
    // cover of beatmap 4 could not be had.
    const expected = [COVER, ...Array.from({ length: 8 }, (_, n) => badge(n))];
    for (const at of [3, 4, 5, 6, 7, 8, 9, 10]) if (at !== 4) expected.push(mapCover(at));
    expect(urlsOf(job)).toEqual(expected);
    for (const picture of job.online!.pictures) expect(picture.sha256).toBe(pictureOf(picture.url));
  });

  it('are asked for once, as one request, and the export asks for none', async () => {
    const { job, calls } = await jobFor({ pp: 545, failed: false });
    const downloads = calls.filter((call) => call.channel === 'osuApi.pictures');
    // The widgets' avatars, and the scenes' pictures.
    expect(downloads).toHaveLength(2);
    expect((downloads[1]!.request as { urls: string[] }).urls).toHaveLength(1 + 8 + 8);
    const { bridge, calls: exportCalls } = flowBridge(answers());
    const exported = await loadWidgetSources(exportInput(bridge, job));
    expect(exportCalls.filter((call) => call.channel.startsWith('osuApi.'))).toEqual([]);
    // The scene data of the export carries them by address.
    const data = buildSceneData({
      widgets: exported,
      board: exported.boards(DEFAULT_BOARD_QUERY),
      play: {
        client: 'stable',
        mods: [],
        auto: false,
        score: 1,
        accuracy: 1,
        maxCombo: 1,
        counts: { count300: 1, count100: 0, count50: 0, countMiss: 0 },
        grade: 'S',
      },
      beatmap: {
        title: 't',
        artist: 'a',
        version: 'v',
        creator: 'c',
        base: {
          cs: 4,
          ar: 9,
          od: 8,
          hp: 6,
          bpm: { main: 180, min: 180, max: 180 },
          lengthMs: 1000,
        },
        cs: 4,
        ar: 9,
        od: 8,
        hp: 6,
        arMs: 600,
        odMs: 30,
        csPx: 40,
        bpm: { main: 180, min: 180, max: 180 },
        lengthMs: 1000,
        backgroundUrl: null,
      },
      playedAt: null,
      onlineBeatmap: job.online!.beatmap,
      topPlays: job.online!.topPlays,
      pictures: job.online!.pictures,
    });
    expect(Object.keys(data.pictures)).toEqual(urlsOf(job));
    expect(data.pictures[COVER]).toBe(pictureOf(COVER));
  });

  it('count a score of the same beatmap as replaced, so that the rows in view are of the list without it', async () => {
    // The score of beatmap 8 (520pp) is the play's own beatmap: the play replaces it.
    const original = BEST[8]!;
    BEST[8] = { ...original, beatmapId: FLOW_BEATMAP_ID };
    try {
      const { job } = await jobFor({ pp: 545, failed: false });
      // Without it: 11 scores and this play at index 6, so 12 rows, the view is places 3 to 11.
      const without = [0, 1, 2, 3, 4, 5, 6, 7, 9, 10, 11];
      const covers = without
        .slice(3, 11)
        .filter((n) => n !== 4)
        .map(mapCover);
      expect(urlsOf(job).filter((url) => url.includes('/beatmaps/'))).toEqual(covers);
    } finally {
      BEST[8] = original;
    }
  });

  it('take no place for a failed play, whatever pp it is given', async () => {
    const { job } = await jobFor({ pp: 545, failed: true });
    expect(urlsOf(job).filter((url) => url.includes('/beatmaps/'))).toEqual(
      [0, 1, 2, 3, 5, 6, 7, 8].map(mapCover),
    );
  });

  it('are the first rows’ covers when the play is not known, and none of the covers for a failed play’s place', async () => {
    const unknown = await jobFor(null);
    expect(urlsOf(unknown.job)).toEqual([
      COVER,
      ...Array.from({ length: 8 }, (_, n) => badge(n)),
      ...[0, 1, 2, 3, 5, 6, 7, 8].map(mapCover),
    ]);
    // A failed play takes no place either: the same rows.
    const failed = await jobFor({ pp: null, failed: true });
    expect(urlsOf(failed.job)).toEqual(urlsOf(unknown.job));
  });
});
