/**
 * Loading the information widgets' sources of a play: what is asked of the main process (the
 * pp channels and, with the osu! API, the beatmap, its leaderboard, the player and their
 * profile pictures), and that any part that fails or is not there yet (the channels answer
 * INTERNAL before they are built) stays null without stopping the rest.
 */
import { describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_BOARD_QUERY,
  DEFAULT_MODS_FILTER,
  createGame,
  createRules,
  effectiveModsFilter,
  framesFromInputs,
  framesWithUpdates,
  generateAutoInputs,
  parseBeatmap,
  processBeatmap,
  recordPlay,
  recordValues,
} from '@ord/core';
import type {
  BoardQuery,
  DifficultyPerformance,
  ExportBoard,
  IpcChannel,
  IpcRequest,
  IpcResult,
  OrdBridge,
  OsuBeatmap,
  OsuLeaderboard,
  OsuScore,
  OsuUser,
  PlayPerformance,
} from '@ord/core';
import { replyOn } from '../../../test-support/website-answer.ts';
import { loadWidgetSources } from '../src/playback/widget-load.ts';
import { applyWidgetFrame } from '../src/playback/widget-sources.ts';
import { elementClipsOf } from '@ord/core/edit';
import type { EditTimeline, ElementClip } from '@ord/core/edit';
import { newTimeline } from './project-fixtures.ts';
import { askOnlineParts, askThrough, loadAvatars } from '../src/playback/online-play.ts';
import { BoardPool } from '../src/playback/board-pool.ts';
import type { OnlineParts } from '../src/playback/online-play.ts';
import { projectBoardQueries } from '../src/playback/project-boards.ts';
import type { WidgetSourceInput } from '../src/playback/widget-load.ts';
import type { HudState } from '../src/render/types.ts';
import { osuFile } from '../../../test-support/osu-file.ts';
import { PlayWebsite } from '../src/playback/play-website.ts';

const MD5 = '0123456789abcdef0123456789abcdef';

const DIFFICULTY: DifficultyPerformance = {
  starRating: 3,
  maxCombo: 5,
  ssPp: 50,
  timedStars: [],
  strains: { sectionMs: 400, startTime: 0, skills: {} },
  calculatorVersion: '1',
};

const PERFORMANCE: PlayPerformance = {
  points: [],
  finalPp: 40,
  fcPp: 45,
  ssPp: 50,
  calculatorVersion: '1',
};

const ONLINE_BEATMAP = { beatmapId: 42, status: 'ranked' } as OsuBeatmap;
const LEADERBOARD = { beatmapId: 42, mods: [], scores: [], fetchedAt: 0 } as OsuLeaderboard;
/** The query of a leaderboard ranked by `order`, global. */
const query = (order: 'pp' | 'score'): BoardQuery => ({
  order,
  size: 100,
  mods: DEFAULT_MODS_FILTER,
});
const USER = { userId: 7, username: 'Someone' } as OsuUser;

type Answers = Partial<Record<IpcChannel, unknown>>;

/** A bridge answering each channel from `answers`, INTERNAL for the others; it logs the calls. */
function fakeBridge(answers: Answers) {
  const calls: { channel: IpcChannel; request: unknown }[] = [];
  const bridge: Pick<OrdBridge, 'invoke'> = {
    invoke: async <C extends IpcChannel>(channel: C, request: IpcRequest<C>) => {
      calls.push({ channel, request });
      if (channel in answers) {
        const answer = answers[channel];
        const value = typeof answer === 'function' ? answer(request) : answer;
        if (value instanceof Error) throw value;
        return { ok: true, value: replyOn(channel, value) } as IpcResult<never>;
      }
      return {
        ok: false,
        error: { code: 'INTERNAL', message: 'Not implemented yet.' },
      } as IpcResult<never>;
    },
  };
  return { bridge, calls, channels: () => calls.map((call) => call.channel) };
}

/**
 * What a test changes of the input: `online` says whether the API is connected (the website is
 * then asked as the player asks it, pictures and all), or gives the website's data (an export
 * job's, with the boards it kept); `board` is the board the play is ranked among (the global one
 * by pp without it).
 */
type Extra = Partial<Omit<WidgetSourceInput, 'online' | 'boards'>> & {
  online?: boolean | (OnlineParts & { boards?: ExportBoard[] });
  board?: BoardQuery;
};

/** A circle and a slider, played by Auto under stable's rules with Classic. */
async function input(
  bridge: Pick<OrdBridge, 'invoke'>,
  extra: Extra = {},
): Promise<WidgetSourceInput> {
  const parsed = parseBeatmap(
    osuFile({
      timingPoints: ['0,500,4,2,0,100,1,0', '1500,-50,4,2,0,100,0,0', '3000,250,4,2,0,100,1,0'],
      hitObjects: ['100,100,1000,1,0', '100,200,2000,2,0,L|300:200,1,200'],
    }),
    'stable',
  );
  const rules = createRules({ client: 'stable', mods: [{ acronym: 'CL' }] });
  const beatmap = processBeatmap(parsed, { mods: rules.mods });
  const frames = framesFromInputs(generateAutoInputs(beatmap));
  const game = createGame(beatmap, { rules });
  const { events } = recordPlay(game, framesWithUpdates(frames, rules.updates));
  const base = {
    bridge,
    beatmapKey: { setId: 'imported:set', md5: MD5 },
    parsed,
    beatmap,
    client: 'stable' as const,
    mods: rules.mods,
    clockRate: 1,
    introStart: -500,
    events,
    playerName: 'Someone',
    playedAt: null,
    utcOffset: null,
    skinName: 'Clean',
  };
  const { online = true, board = DEFAULT_BOARD_QUERY, ...rest } = extra;
  const asked = { ...base, ...rest };
  const replayMods = asked.mods.map((mod) => mod.acronym);
  if (typeof online !== 'boolean') {
    // The website's data of a job: its boards are the ones the pool answers with.
    const boards = new BoardPool(online.beatmap, replayMods, asked.client);
    boards.seed(online.boards ?? []);
    return { ...asked, online, boards };
  }
  const ask = askThrough(bridge);
  const website = new PlayWebsite({
    invoke: async (channel, request) =>
      channel === 'osuApi.status'
        ? ({
            ok: true,
            value: { state: online ? 'connected' : 'notConfigured' },
          } as IpcResult<never>)
        : bridge.invoke(channel, request),
  });
  const known = await askOnlineParts(website, {
    md5: asked.beatmapKey.md5,
    playerName: asked.playerName,
  });
  const boards = new BoardPool(known.beatmap, replayMods, asked.client, website);
  await boards.ensure([board]);
  const scores = boards.knownScores([board]);
  const avatars = await loadAvatars(ask, { player: known.player, scores });
  return { ...asked, boards, online: { ...known, avatars } };
}

/** The sources of the input a test is about to make. */
const loadFrom = async (given: Promise<WidgetSourceInput>) => loadWidgetSources(await given);

const NO_PARTS: OnlineParts = { beatmap: null, player: null, avatars: [] };

describe('loadWidgetSources', () => {
  it('asks for the pp and the online data and keeps what came back', async () => {
    const { bridge, calls } = fakeBridge({
      'pp.difficulty': DIFFICULTY,
      'pp.play': PERFORMANCE,
      'osuApi.beatmap': ONLINE_BEATMAP,
      'osuApi.leaderboard': LEADERBOARD,
      'osuApi.user': USER,
    });
    const sources = await loadWidgetSources(await input(bridge));
    expect(sources).toMatchObject({
      client: 'stable',
      mods: [{ acronym: 'CL' }],
      clockRate: 1,
      firstObjectTime: 1000,
      introStart: -500,
      bpm: [
        { time: 0, value: 120 },
        { time: 3000, value: 240 },
      ],
      difficulty: DIFFICULTY,
      performance: PERFORMANCE,
      player: USER,
      playerName: 'Someone',
      markedFailTime: null,
      sliderBreakTimes: [],
    });
    expect(sources.boards(DEFAULT_BOARD_QUERY)).toMatchObject({ scores: [], order: 'pp' });
    expect(sources.lastObjectEnd).toBeGreaterThan(2000);
    const request = (channel: IpcChannel) =>
      calls.find((call) => call.channel === channel)!.request;
    expect(request('pp.difficulty')).toEqual({
      beatmap: { setId: 'imported:set', md5: MD5 },
      mods: [{ acronym: 'CL' }],
    });
    const play = request('pp.play') as { snapshots: { objects: number }[] };
    expect(play.snapshots.map((snapshot) => snapshot.objects)).toEqual([1, 2]);
    expect(request('osuApi.beatmap')).toEqual({ md5: MD5, allowExpired: true });
    expect(request('osuApi.leaderboard')).toEqual({
      beatmapId: 42,
      mods: [],
      limit: 100,
      allowExpired: true,
    });
    expect(request('osuApi.user')).toEqual({ username: 'Someone', allowExpired: true });
  });

  describe('the player’s own uploaded score on the board', () => {
    /** A website score of `userId` as a stable play with Classic would have it. */
    const scoreOf = (userId: number, pp: number | null, extra: Partial<OsuScore> = {}): OsuScore =>
      ({
        scoreId: userId * 1000,
        legacyScoreId: userId,
        user: { userId, username: `player ${userId}`, avatarUrl: null },
        mods: [{ acronym: 'CL' }],
        statistics: {},
        pp,
        totalScore: 1,
        legacyTotalScore: 1,
        ...extra,
      }) as unknown as OsuScore;
    const parts = (scores: OsuScore[]) => ({
      ...NO_PARTS,
      beatmap: ONLINE_BEATMAP,
      boards: [
        {
          filter: JSON.stringify(effectiveModsFilter(DEFAULT_MODS_FILTER)),
          order: null,
          scores,
          incomplete: false,
          limits: [],
        },
      ],
      player: USER,
    });
    const users = async (scores: OsuScore[], extra: Extra = {}, calculated = true) => {
      const { bridge } = fakeBridge(
        calculated ? { 'pp.difficulty': DIFFICULTY, 'pp.play': PERFORMANCE } : {},
      );
      const sources = await loadWidgetSources(
        await input(bridge, { online: parts(scores), ...extra }),
      );
      return sources.boards(DEFAULT_BOARD_QUERY)!.scores.map((score) => score.user.userId);
    };

    it('is left off the board when it is the play: the player, pp, mods and client the play has', async () => {
      const own = scoreOf(7, 40.2);
      const rival = scoreOf(8, 10);
      // The final pp is 40 (the calculator's answer); the website's own score is 40.2.
      expect(await users([own, rival])).toEqual([8]);
      // Another player's score of the same pp, other mods, another client, or another pp: kept.
      expect(await users([scoreOf(9, 40.2), rival])).toEqual([9, 8]);
      expect(
        await users([scoreOf(7, 40.2, { mods: [{ acronym: 'CL' }, { acronym: 'HD' }] }), rival]),
      ).toEqual([7, 8]);
      expect(await users([scoreOf(7, 40.2, { legacyScoreId: null }), rival])).toEqual([7, 8]);
      expect(await users([scoreOf(7, 55), rival])).toEqual([7, 8]);
    });

    it('is kept when the play failed (the website gives it no pp, it is not that score)', async () => {
      const failed = [{ type: 'failed', time: 1800 } as const];
      expect(await users([scoreOf(7, 40.2), scoreOf(8, 10)], { events: failed })).toEqual([7, 8]);
    });

    it('is told by the total score when the calculator gave no pp', async () => {
      const { events } = await input(fakeBridge({}).bridge);
      const total = recordValues(events).scores.at(-1)!.value;
      const own = scoreOf(7, null, { legacyTotalScore: total });
      const other = scoreOf(7, null, { legacyTotalScore: total + 1 });
      expect(await users([own, scoreOf(8, null)], {}, false)).toEqual([8]);
      expect(await users([other, scoreOf(8, null)], {}, false)).toEqual([7, 8]);
    });
  });

  it('knows where the play was marked failed from its events', async () => {
    const { bridge } = fakeBridge({});
    const stopped = await loadWidgetSources(
      await input(bridge, { events: [{ type: 'failed', time: 1800 }] }),
    );
    expect(stopped.markedFailTime).toBe(1800);
    // A play that goes on after failing is marked as well.
    const goesOn = await loadWidgetSources(
      await input(bridge, { events: [{ type: 'markedFailed', time: 1500 }] }),
    );
    expect(goesOn.markedFailTime).toBe(1500);
    const passed = await loadWidgetSources(await input(bridge, { events: [] }));
    expect(passed.markedFailTime).toBeNull();
  });

  it('fixes the date, the skin and the beatmap page of the text the user adds', async () => {
    const { bridge, calls } = fakeBridge({
      'osuApi.beatmap': { ...ONLINE_BEATMAP, beatmapsetId: 7 },
    });
    const playedAt = new Date(2026, 9, 31, 12).getTime();
    const sources = await loadWidgetSources(await input(bridge, { playedAt, skinName: 'My Skin' }));
    expect(sources.playText).toMatchObject({
      player: 'Someone',
      date: '2026-10-31',
      skin: 'My Skin',
      // The `.osu` names no ids: the website's beatmap, asked for once for the leaderboard too.
      beatmap_url: 'https://osu.ppy.sh/beatmapsets/7#osu/42',
    });
    expect(calls.filter((call) => call.channel === 'osuApi.beatmap')).toHaveLength(1);
    const offline = await loadWidgetSources(await input(fakeBridge({}).bridge, { online: false }));
    expect(offline.playText).toMatchObject({ date: '', skin: 'Clean', beatmap_url: '' });
    // In the zone of an export job: 23:30 UTC is the next day nine hours ahead, whatever this
    // computer's zone.
    const late = Date.UTC(2026, 9, 31, 23, 30);
    for (const [utcOffset, date] of [
      [540, '2026-11-01'],
      [0, '2026-10-31'],
      [-300, '2026-10-31'],
    ] as const) {
      const zoned = await loadWidgetSources(
        await input(fakeBridge({}).bridge, { online: false, playedAt: late, utcOffset }),
      );
      expect(zoned.playText?.date).toBe(date);
    }
  });

  it('ranks the leaderboard as the time line’s leaderboard asks', async () => {
    const answers = {
      'osuApi.beatmap': ONLINE_BEATMAP,
      'osuApi.leaderboard': {
        ...LEADERBOARD,
        // The play is stable's: it is ranked by stable's score.
        scores: [
          { totalScore: 1000, legacyTotalScore: 900, pp: 10, user: { userId: 1, avatarUrl: null } },
        ],
      } as unknown as OsuLeaderboard,
    };
    const byScore = await loadWidgetSources(
      await input(fakeBridge(answers).bridge, { board: query('score') }),
    );
    expect(byScore.boards(query('score'))?.order).toBe('score');
    // Without every score's total it cannot rank by score: by pp, with a warning.
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const missing = await loadWidgetSources(
      await input(
        fakeBridge({
          ...answers,
          'osuApi.leaderboard': {
            ...LEADERBOARD,
            scores: [{ pp: 10, user: { userId: 1, avatarUrl: null } }],
          },
        }).bridge,
        { board: query('score') },
      ),
    );
    expect(missing.boards(query('score'))?.order).toBe('pp');
    expect(warn).toHaveBeenCalledOnce();
    warn.mockRestore();
  });

  it('ranks by score when the pp of the play could not be had, by pp when it could', async () => {
    const answers = {
      'pp.difficulty': DIFFICULTY,
      'osuApi.beatmap': ONLINE_BEATMAP,
      'osuApi.leaderboard': {
        ...LEADERBOARD,
        scores: [
          { totalScore: 1000, legacyTotalScore: 900, pp: 10, user: { userId: 1, avatarUrl: null } },
        ],
      } as unknown as OsuLeaderboard,
    };
    const known = await loadWidgetSources(
      await input(fakeBridge({ ...answers, 'pp.play': PERFORMANCE }).bridge, {
        board: query('pp'),
      }),
    );
    expect(known.boards(query('pp'))?.order).toBe('pp');
    // No `pp.play` answer (the calculator is unavailable or failed): the play has no pp to place.
    const unknown = await loadWidgetSources(
      await input(fakeBridge(answers).bridge, { board: query('pp') }),
    );
    expect(unknown.performance).toBeNull();
    expect(unknown.boards(query('pp'))?.order).toBe('score');
    // The same when the calculation is switched off.
    const off = await loadWidgetSources(
      await input(fakeBridge({ ...answers, 'pp.play': PERFORMANCE }).bridge, {
        board: query('pp'),
        performance: false,
      }),
    );
    expect(off.boards(query('pp'))?.order).toBe('score');
  });

  /** The default time line's leaderboard clip (the first one), and the time line. */
  function boards(): { timeline: EditTimeline; board: ElementClip } {
    const timeline = newTimeline();
    const board = elementClipsOf(timeline).find((c) => c.type === 'leaderboard')!;
    // Only the leaderboard's own track: the other elements of the default look ask for boards too.
    timeline.video = timeline.video.filter((track) => track.clips.includes(board));
    return { timeline, board };
  }

  /** `timeline` with a copy of `board` on a track of its own, above the others. */
  function withCopy(
    timeline: EditTimeline,
    board: ElementClip,
    change: Partial<ElementClip>,
  ): ElementClip {
    const copy: ElementClip = { ...structuredClone(board), id: 'other-board-1', ...change };
    timeline.video.push({
      id: 'other-board',
      name: 'Other board',
      group: null,
      locked: false,
      kind: 'video',
      disabled: false,
      clips: [copy],
      transitions: [],
    } as EditTimeline['video'][number]);
    return copy;
  }

  it('asks for the board of each clip that shows the play’s place, each board once', () => {
    const { timeline, board } = boards();
    // A new leaderboard ranks by pp, among every score, listing 100.
    expect(projectBoardQueries(timeline, 'horizontal')).toEqual([
      { ...query('pp'), scoresFrom: 'unset', leaderboard: true },
    ]);
    board.options = { ...board.options, order: 'score', modsMode: 'custom', modsCombos: 'DT' };
    const [asked] = projectBoardQueries(timeline, 'horizontal');
    expect(asked!.order).toBe('score');
    expect(asked!.mods).toMatchObject({ mode: 'custom', combos: ['DT'] });
    // A disabled clip is not drawn: it asks for nothing.
    board.disabled = true;
    expect(projectBoardQueries(timeline, 'horizontal')).toEqual([]);
    // Nor does one on a track that is off.
    board.disabled = false;
    const track = timeline.video.find((entry) => entry.clips.includes(board))!;
    track.disabled = true;
    expect(projectBoardQueries(timeline, 'horizontal')).toEqual([]);
    expect(projectBoardQueries({ video: [] }, 'horizontal')).toEqual([]);
  });

  it('reads how many scores each leaderboard lists, 100 when the value is no size', () => {
    const { timeline, board } = boards();
    board.options = { ...board.options, boardSize: '50' };
    expect(projectBoardQueries(timeline, 'horizontal')[0]!.size).toBe(50);
    board.options = { ...board.options, boardSize: '75' };
    expect(projectBoardQueries(timeline, 'horizontal')[0]!.size).toBe(100);
  });

  it('gives each leaderboard its own board: two that disagree ask for two boards', () => {
    const { timeline, board } = boards();
    board.options = { ...board.options, order: 'score', boardSize: '50', modsMode: 'replay' };
    const other = withCopy(timeline, board, {});
    other.options = { ...other.options, order: 'pp', boardSize: '100', modsMode: 'global' };
    const asked = projectBoardQueries(timeline, 'horizontal');
    // The default look has more clips that read the place: every distinct board once.
    expect(asked).toContainEqual(expect.objectContaining({ order: 'score', size: 50 }));
    expect(asked).toContainEqual(expect.objectContaining({ order: 'pp', size: 100 }));
    expect(new Set(asked.map((query) => JSON.stringify(query))).size).toBe(asked.length);
  });

  it('does not ask twice for two filters that list the same scores', () => {
    const { timeline, board } = boards();
    // A global filter has no use for its combinations and switches: they may be left over.
    board.options = { ...board.options, modsMode: 'global', modsCombos: 'NM,DT', modsSd: false };
    const other = withCopy(timeline, board, {});
    other.options = { ...other.options, modsCombos: '', modsSd: true, modsHd: false };
    expect(projectBoardQueries(timeline, 'horizontal')).toHaveLength(1);
    // Custom ones do differ by their switches.
    for (const clip of [board, other]) {
      clip.options = { ...clip.options, modsMode: 'custom', modsCombos: 'DT' };
    }
    expect(projectBoardQueries(timeline, 'horizontal')).toHaveLength(2);
  });

  it('asks for the thumbnail’s board besides the clips’', () => {
    const { timeline } = boards();
    const thumbnail = {
      styleId: 'builtin:thumbnail.arc',
      options: { order: 'score', boardSize: '50' },
    };
    const asked = projectBoardQueries(timeline, 'horizontal', thumbnail);
    expect(asked).toContainEqual(expect.objectContaining({ order: 'score', size: 50 }));
    expect(asked).toContainEqual(expect.objectContaining(query('pp')));
  });

  it('names the filter of the leaderboard it draws', async () => {
    const answers = {
      'osuApi.beatmap': ONLINE_BEATMAP,
      'osuApi.leaderboard': {
        ...LEADERBOARD,
        scores: [{ totalScore: 1000, pp: 10, user: { userId: 1, avatarUrl: null } }],
      } as unknown as OsuLeaderboard,
    };
    const mods: BoardQuery['mods'] = { ...DEFAULT_MODS_FILTER, mode: 'replay' };
    const sources = await loadWidgetSources(
      await input(fakeBridge(answers).bridge, { board: { order: 'score', size: 100, mods } }),
    );
    // The replay's mods are Classic only: they are not asked for, so the combination is NM.
    expect(sources.boards({ order: 'score', size: 100, mods })?.filter).toBe('NM');
    const global = await loadWidgetSources(await input(fakeBridge(answers).bridge));
    expect(global.boards(DEFAULT_BOARD_QUERY)?.filter).toBe('');
  });

  it('goes on with nulls while the channels are not there (INTERNAL) or fail', async () => {
    const { bridge } = fakeBridge({ 'pp.play': new Error('gone') });
    const sources = await loadWidgetSources(await input(bridge));
    expect(sources).toMatchObject({
      difficulty: null,
      performance: null,
      player: null,
    });
    expect(sources.boards(DEFAULT_BOARD_QUERY)).toBeNull();
    expect(sources.bpm).toHaveLength(2);
  });

  it('asks nothing online without the API, nor for Auto or a replay without a name', async () => {
    const offline = fakeBridge({});
    await loadWidgetSources(await input(offline.bridge, { online: false }));
    expect(offline.channels().sort()).toEqual(['pp.difficulty', 'pp.play']);
    const auto = fakeBridge({ 'osuApi.beatmap': ONLINE_BEATMAP });
    await loadWidgetSources(await input(auto.bridge, { playerName: 'Auto' }));
    expect(auto.channels()).not.toContain('osuApi.user');
    const unnamed = fakeBridge({ 'osuApi.beatmap': ONLINE_BEATMAP });
    await loadWidgetSources(await input(unnamed.bridge, { playerName: '' }));
    expect(unnamed.channels()).not.toContain('osuApi.user');
  });

  it('has no leaderboard for a difficulty the website does not rank', async () => {
    const { bridge, channels } = fakeBridge({
      'osuApi.beatmap': { ...ONLINE_BEATMAP, status: 'graveyard' },
      'osuApi.leaderboard': LEADERBOARD,
    });
    const sources = await loadWidgetSources(await input(bridge));
    expect(sources.boards(DEFAULT_BOARD_QUERY)).toBeNull();
    expect(channels()).not.toContain('osuApi.leaderboard');
  });

  it('asks nothing about a difficulty without its MD5', async () => {
    const { bridge, channels } = fakeBridge({});
    const sources = await loadFrom(
      input(bridge, { beatmapKey: { setId: 'imported:set', md5: '' } }),
    );
    expect(channels()).toEqual(['osuApi.user']);
    expect(sources.difficulty).toBeNull();
  });
});

describe('the profile pictures of the widgets’ sources', () => {
  const hash = (n: number) => String(n).repeat(64).slice(0, 64);
  const picture = (userId: number) => `https://a.ppy.sh/${userId}?1700000000.png`;
  /** A leaderboard of `count` players, each with a picture but every third. */
  function board(count: number): OsuLeaderboard {
    const scores = Array.from({ length: count }, (_, index) => ({
      user: {
        userId: 100 + index,
        username: `Fake Rival ${index}`,
        countryCode: null,
        avatarUrl: index % 3 === 2 ? null : picture(100 + index),
      },
      pp: 500 - index,
      totalScore: 1000,
      legacyTotalScore: 900,
    }));
    return { ...LEADERBOARD, scores } as unknown as OsuLeaderboard;
  }

  it('asks once for the pictures of the player and the leaderboard, without any API request', async () => {
    const user = { ...USER, avatarUrl: picture(7) };
    const { bridge, calls } = fakeBridge({
      'osuApi.beatmap': ONLINE_BEATMAP,
      'osuApi.leaderboard': board(50),
      'osuApi.user': user,
      'osuApi.pictures': null,
    });
    // The store answers a hash for each address but the second one's.
    const answer = (urls: string[]) =>
      urls.map((_url, index) => (index === 1 ? null : hash(index % 10)));
    const invoke = bridge.invoke;
    bridge.invoke = (async (channel: IpcChannel, request: never) => {
      if (channel !== 'osuApi.pictures') return invoke(channel, request);
      calls.push({ channel, request });
      return { ok: true, value: answer((request as { urls: string[] }).urls) };
    }) as typeof bridge.invoke;
    const sources = await loadWidgetSources(await input(bridge));
    const asked = calls.filter((call) => call.channel === 'osuApi.pictures');
    expect(asked).toHaveLength(1);
    const { urls } = asked[0]!.request as { urls: string[] };
    // The player first, then each player of the leaderboard with a picture, once.
    const rivals = board(50).scores.filter((score) => score.user.avatarUrl !== null);
    expect(urls).toEqual([picture(7), ...rivals.map((score) => score.user.avatarUrl)]);
    expect(sources.avatars).toEqual(
      [7, ...rivals.map((score) => score.user.userId)].flatMap((userId, index) =>
        index === 1 ? [] : [{ userId, sha256: hash(index % 10) }],
      ),
    );
    // The leaderboard's pictures cost no request of the API: one request of each.
    const api = calls
      .map((call) => call.channel)
      .filter((channel) => channel !== 'osuApi.pictures');
    expect(api.filter((channel) => channel.startsWith('osuApi.')).sort()).toEqual([
      'osuApi.beatmap',
      'osuApi.leaderboard',
      'osuApi.user',
    ]);
  });

  it('draws the website’s data it is given (an export job’s) and asks the website nothing', async () => {
    const given = {
      beatmap: { ...ONLINE_BEATMAP, beatmapsetId: 7 },
      boards: [
        {
          filter: JSON.stringify(effectiveModsFilter(DEFAULT_MODS_FILTER)),
          order: null,
          scores: board(3).scores,
          incomplete: false,
          limits: [],
        },
      ],
      player: { ...USER, avatarUrl: picture(7) },
      avatars: [{ userId: 100, sha256: hash(1) }],
    };
    const { bridge, channels } = fakeBridge({});
    const sources = await loadWidgetSources(
      await input(bridge, { online: given, board: query('score') }),
    );
    expect(sources.avatars).toEqual(given.avatars);
    expect(sources.avatars).not.toBe(given.avatars);
    expect(sources.boards(query('score'))).toEqual({
      scores: given.boards[0]!.scores,
      limits: [],
      size: 100,
      order: 'score',
      filter: '',
    });
    expect(sources.player).toBe(given.player);
    expect(sources.playText?.beatmap_url).toBe('https://osu.ppy.sh/beatmapsets/7#osu/42');
    expect(channels().filter((channel) => channel.startsWith('osuApi.'))).toEqual([]);
  });

  it('has none without the API, without pictures, or when they cannot be had', async () => {
    const offline = fakeBridge({});
    expect(
      (await loadWidgetSources(await input(offline.bridge, { online: false }))).avatars,
    ).toEqual([]);
    const none = fakeBridge({ 'osuApi.user': { ...USER, avatarUrl: null } });
    expect((await loadWidgetSources(await input(none.bridge))).avatars).toEqual([]);
    expect(none.channels()).not.toContain('osuApi.pictures');
    const failing = fakeBridge({ 'osuApi.user': { ...USER, avatarUrl: picture(7) } });
    expect((await loadWidgetSources(await input(failing.bridge))).avatars).toEqual([]);
    expect(failing.channels()).toContain('osuApi.pictures');
  });
});

describe('applyWidgetFrame', () => {
  const live = {
    score: 0,
    accuracy: 1,
    combo: 0,
    maxCombo: 0,
    misses: 0,
    health: 1,
    grade: 'SS' as const,
  };

  it('leaves the widgets empty until the sources are there', () => {
    const hud: Pick<HudState, 'widgets' | 'widgetSources'> = {};
    applyWidgetFrame(undefined, live, 0, hud);
    expect(hud).toEqual({ widgets: null, widgetSources: null });
    applyWidgetFrame({ sources: null }, live, 0, hud);
    expect(hud).toEqual({ widgets: null, widgetSources: null });
  });
});
