/**
 * Loading the information widgets' sources of a play: what is asked of the main process (the
 * pp channels and, with the osu! API, the beatmap, its leaderboard, the player and their
 * profile pictures), and that any part that fails or is not there yet (the channels answer
 * INTERNAL before they are built) stays null without stopping the rest.
 */
import { describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_MODS_FILTER,
  createGame,
  createRules,
  framesFromInputs,
  framesWithUpdates,
  generateAutoInputs,
  parseBeatmap,
  processBeatmap,
  recordPlay,
  recordValues,
} from '@ord/core';
import type {
  DifficultyPerformance,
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
import {
  applyWidgetFrame,
  leaderboardQuery,
  loadWidgetSources,
  readLeaderboardQuery,
} from '../src/playback/widget-sources.ts';
import { elementClipsOf } from '@ord/core/edit';
import type { EditTimeline, ElementClip } from '@ord/core/edit';
import { newTimeline } from './project-fixtures.ts';
import { askOnlineParts, askThrough, loadAvatars } from '../src/playback/online-play.ts';
import type { LeaderboardQuery, OnlineParts } from '../src/playback/online-play.ts';
import type { WidgetSourceInput } from '../src/playback/widget-sources.ts';
import type { HudState } from '../src/render/types.ts';
import { resolveHudStyle } from '../src/render/hud/hud-styles.ts';
import { osuFile } from '../../../test-support/osu-file.ts';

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
const query = (order: 'pp' | 'score'): LeaderboardQuery => ({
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
        return { ok: true, value } as IpcResult<never>;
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
 * job's).
 */
type Extra = Partial<Omit<WidgetSourceInput, 'online'>> & { online?: boolean | OnlineParts };

/** A circle and a slider, played by Auto under stable's rules with Classic. */
function input(bridge: Pick<OrdBridge, 'invoke'>, extra: Extra = {}): WidgetSourceInput {
  const parsed = parseBeatmap(
    osuFile({
      timingPoints: ['0,500,4,2,0,100,1,0', '1500,-50,4,2,0,100,0,0', '3000,250,4,2,0,100,1,0'],
      hitObjects: ['100,100,1000,1,0', '100,200,2000,2,0,L|300:200,1,200'],
    }),
  );
  const rules = createRules({ client: 'stable', mods: [{ acronym: 'CL' }] });
  const beatmap = processBeatmap(parsed, { mods: rules.mods });
  const frames = framesFromInputs(generateAutoInputs(beatmap));
  const game = createGame(beatmap, { rules });
  const { events } = recordPlay(game, framesWithUpdates(frames, rules.updates));
  const base: WidgetSourceInput = {
    bridge,
    beatmapKey: { setId: 'imported:set', md5: MD5 },
    parsed,
    beatmap,
    client: 'stable',
    mods: rules.mods,
    clockRate: 1,
    introStart: -500,
    events,
    playerName: 'Someone',
    playedAt: null,
    utcOffset: null,
    skinName: 'Clean',
    online: Promise.resolve(NO_PARTS),
  };
  const { online = true, ...rest } = extra;
  const asked = { ...base, ...rest };
  if (typeof online !== 'boolean') return { ...asked, online };
  const ask = askThrough(bridge);
  const parts = askOnlineParts(ask, {
    md5: asked.beatmapKey.md5,
    playerName: asked.playerName,
    online,
    replayMods: asked.mods.map((mod) => mod.acronym),
    client: asked.client,
    ...(asked.leaderboard === undefined ? {} : { query: asked.leaderboard }),
  });
  return {
    ...asked,
    online: parts.then(async (known) => ({ ...known, avatars: await loadAvatars(ask, known) })),
  };
}

const NO_PARTS: OnlineParts = {
  beatmap: null,
  leaderboard: null,
  leaderboardIncomplete: false,
  leaderboardLimits: [],
  player: null,
  avatars: [],
};

describe('loadWidgetSources', () => {
  it('asks for the pp and the online data and keeps what came back', async () => {
    const { bridge, calls } = fakeBridge({
      'pp.difficulty': DIFFICULTY,
      'pp.play': PERFORMANCE,
      'osuApi.beatmap': ONLINE_BEATMAP,
      'osuApi.leaderboard': LEADERBOARD,
      'osuApi.user': USER,
    });
    const sources = await loadWidgetSources(input(bridge));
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
      leaderboard: { scores: [], order: 'pp' },
      player: USER,
      playerName: 'Someone',
      markedFailTime: null,
      sliderBreakTimes: [],
    });
    expect(sources.lastObjectEnd).toBeGreaterThan(2000);
    const request = (channel: IpcChannel) =>
      calls.find((call) => call.channel === channel)!.request;
    expect(request('pp.difficulty')).toEqual({
      beatmap: { setId: 'imported:set', md5: MD5 },
      mods: [{ acronym: 'CL' }],
    });
    const play = request('pp.play') as { snapshots: { objects: number }[] };
    expect(play.snapshots.map((snapshot) => snapshot.objects)).toEqual([1, 2]);
    expect(request('osuApi.beatmap')).toEqual({ md5: MD5 });
    expect(request('osuApi.leaderboard')).toEqual({ beatmapId: 42, mods: [], limit: 100 });
    expect(request('osuApi.user')).toEqual({ username: 'Someone' });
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
    const parts = (scores: OsuScore[]): OnlineParts => ({
      ...NO_PARTS,
      beatmap: ONLINE_BEATMAP,
      leaderboard: scores,
      player: USER,
    });
    const users = async (scores: OsuScore[], extra: Extra = {}, calculated = true) => {
      const { bridge } = fakeBridge(
        calculated ? { 'pp.difficulty': DIFFICULTY, 'pp.play': PERFORMANCE } : {},
      );
      const sources = await loadWidgetSources(input(bridge, { online: parts(scores), ...extra }));
      return sources.leaderboard!.scores.map((score) => score.user.userId);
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
      const { events } = input(fakeBridge({}).bridge);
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
      input(bridge, { events: [{ type: 'failed', time: 1800 }] }),
    );
    expect(stopped.markedFailTime).toBe(1800);
    // A play that goes on after failing is marked as well.
    const goesOn = await loadWidgetSources(
      input(bridge, { events: [{ type: 'markedFailed', time: 1500 }] }),
    );
    expect(goesOn.markedFailTime).toBe(1500);
    const passed = await loadWidgetSources(input(bridge, { events: [] }));
    expect(passed.markedFailTime).toBeNull();
  });

  it('fixes the date, the skin and the beatmap page of the text the user adds', async () => {
    const { bridge, calls } = fakeBridge({
      'osuApi.beatmap': { ...ONLINE_BEATMAP, beatmapsetId: 7 },
    });
    const playedAt = new Date(2026, 9, 31, 12).getTime();
    const sources = await loadWidgetSources(input(bridge, { playedAt, skinName: 'My Skin' }));
    expect(sources.playText).toMatchObject({
      player: 'Someone',
      date: '2026-10-31',
      skin: 'My Skin',
      // The `.osu` names no ids: the website's beatmap, asked for once for the leaderboard too.
      beatmap_url: 'https://osu.ppy.sh/beatmapsets/7#osu/42',
    });
    expect(calls.filter((call) => call.channel === 'osuApi.beatmap')).toHaveLength(1);
    const offline = await loadWidgetSources(input(fakeBridge({}).bridge, { online: false }));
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
        input(fakeBridge({}).bridge, { online: false, playedAt: late, utcOffset }),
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
      input(fakeBridge(answers).bridge, { leaderboard: query('score') }),
    );
    expect(byScore.leaderboard?.order).toBe('score');
    // Without every score's total it cannot rank by score: by pp, with a warning.
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const missing = await loadWidgetSources(
      input(
        fakeBridge({
          ...answers,
          'osuApi.leaderboard': {
            ...LEADERBOARD,
            scores: [{ pp: 10, user: { userId: 1, avatarUrl: null } }],
          },
        }).bridge,
        { leaderboard: query('score') },
      ),
    );
    expect(missing.leaderboard?.order).toBe('pp');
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
      input(fakeBridge({ ...answers, 'pp.play': PERFORMANCE }).bridge, {
        leaderboard: query('pp'),
      }),
    );
    expect(known.leaderboard?.order).toBe('pp');
    // No `pp.play` answer (the calculator is unavailable or failed): the play has no pp to place.
    const unknown = await loadWidgetSources(
      input(fakeBridge(answers).bridge, { leaderboard: query('pp') }),
    );
    expect(unknown.performance).toBeNull();
    expect(unknown.leaderboard?.order).toBe('score');
    // The same when the calculation is switched off.
    const off = await loadWidgetSources(
      input(fakeBridge({ ...answers, 'pp.play': PERFORMANCE }).bridge, {
        leaderboard: query('pp'),
        performance: false,
      }),
    );
    expect(off.leaderboard?.order).toBe('score');
  });

  /** The default time line's leaderboard clip (the first one), and the time line. */
  function boards(): { timeline: EditTimeline; board: ElementClip } {
    const timeline = newTimeline();
    return { timeline, board: elementClipsOf(timeline).find((c) => c.type === 'leaderboard')! };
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

  it('reads what the time line’s leaderboard asks for', () => {
    const { timeline, board } = boards();
    // A new leaderboard ranks by pp.
    expect(leaderboardQuery(timeline)).toEqual(query('pp'));
    board.options = { ...board.options, order: 'score', modsMode: 'custom', modsCombos: 'DT' };
    const asked = leaderboardQuery(timeline);
    expect(asked.order).toBe('score');
    expect(asked.mods).toMatchObject({ mode: 'custom', combos: ['DT'] });
    // A disabled clip is not drawn: the global leaderboard by pp.
    board.disabled = true;
    expect(leaderboardQuery(timeline)).toEqual(query('pp'));
    // So is one on a track that is off.
    board.disabled = false;
    const track = timeline.video.find((entry) => entry.clips.includes(board))!;
    track.disabled = true;
    expect(leaderboardQuery(timeline)).toEqual(query('pp'));
  });

  it('asks for pp when the time line has no leaderboard, and by score for one stored without an order', () => {
    expect(leaderboardQuery({ video: [] })).toEqual(query('pp'));
    expect(readLeaderboardQuery({ video: [] }).query.order).toBe('pp');
    // An element stored without an order ranked by score when it was stored, and still does.
    const { timeline, board } = boards();
    const { order: _stored, ...without } = board.options;
    board.options = without;
    expect(leaderboardQuery(timeline).order).toBe('score');
    board.options = { ...without, order: 'pp' };
    expect(leaderboardQuery(timeline).order).toBe('pp');
    // An order that is no choice is no order: it asks for what the renderer draws, by score.
    board.options = { ...without, order: 'rank' };
    expect(leaderboardQuery(timeline).order).toBe('score');
    const drawn = resolveHudStyle(board);
    expect('options' in drawn && drawn.options.order).toBe('score');
  });

  it('reads how many scores the time line’s leaderboard lists, 100 when it stored no size', () => {
    const { timeline, board } = boards();
    // A new leaderboard lists 100.
    expect(leaderboardQuery(timeline).size).toBe(100);
    board.options = { ...board.options, boardSize: '50' };
    expect(leaderboardQuery(timeline).size).toBe(50);
    // One stored before the option existed, or with a value that is no size, lists 100.
    const { boardSize: _stored, ...without } = board.options;
    board.options = without;
    expect(leaderboardQuery(timeline).size).toBe(100);
    board.options = { ...without, boardSize: '75' };
    expect(leaderboardQuery(timeline).size).toBe(100);
    expect(leaderboardQuery({ video: [] }).size).toBe(100);
  });

  it('follows the first leaderboard’s size and warns that the others differ', () => {
    const { timeline, board } = boards();
    board.options = { ...board.options, boardSize: '50' };
    const other = withCopy(timeline, board, {});
    other.options = { ...other.options, boardSize: '100' };
    const { query: read, problems } = readLeaderboardQuery(timeline);
    expect(read.size).toBe(50);
    expect(problems).toEqual([expect.stringContaining('different sizes')]);
    // The same size is nothing to warn about.
    other.options = { ...other.options, boardSize: '50' };
    expect(readLeaderboardQuery(timeline).problems).toEqual([]);
  });

  it('takes the first leaderboard clip by start, and at the same start the lower track', () => {
    const { timeline, board } = boards();
    board.options = { ...board.options, order: 'pp' };
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    // A second one on a track above, from the same start: the lower track's clip comes first.
    const other = withCopy(timeline, board, {});
    other.options = { ...other.options, order: 'score' };
    expect(leaderboardQuery(timeline).order).toBe('pp');
    // One that starts earlier comes first, whatever its track.
    other.start = board.start - 1000;
    expect(leaderboardQuery(timeline).order).toBe('score');
    warn.mockRestore();
  });

  it('warns once for each way two leaderboard clips disagree', () => {
    const { timeline, board } = boards();
    board.options = { ...board.options, order: 'score', modsMode: 'replay' };
    const other = withCopy(timeline, board, {});
    other.options = { ...other.options, order: 'pp', modsMode: 'global' };
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const first = leaderboardQuery(timeline);
    expect(first.order).toBe('score');
    expect(first.mods.mode).toBe('replay');
    // The two leaderboards disagree in the order and in the filter: one warning each.
    expect(warn.mock.calls.map(([message]) => String(message))).toEqual([
      expect.stringContaining('sorted differently'),
      expect.stringContaining('filter mods differently'),
    ]);
    warn.mockRestore();
  });

  it('does not call two filters different when they list the same scores', () => {
    const { timeline, board } = boards();
    // A global filter has no use for its combinations and switches: they may be left over.
    board.options = { ...board.options, modsMode: 'global', modsCombos: 'NM,DT', modsSd: false };
    const other = withCopy(timeline, board, {});
    other.options = { ...other.options, modsCombos: '', modsSd: true, modsHd: false };
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    leaderboardQuery(timeline);
    expect(warn).not.toHaveBeenCalled();
    // Custom ones do differ by their switches.
    for (const clip of [board, other]) {
      clip.options = { ...clip.options, modsMode: 'custom', modsCombos: 'DT' };
    }
    leaderboardQuery(timeline);
    expect(warn).toHaveBeenCalledOnce();
    expect(String(warn.mock.calls[0]![0])).toContain('filter mods differently');
    warn.mockRestore();
  });

  it('reads the time line quietly for readLeaderboardQuery, naming what is wrong', () => {
    const { timeline, board } = boards();
    withCopy(timeline, board, { options: { ...board.options, order: 'score' } });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { query: read, problems } = readLeaderboardQuery(timeline);
    expect(read.order).toBe('pp');
    expect(problems).toEqual([expect.stringContaining('sorted differently')]);
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  it('names the filter of the leaderboard it draws', async () => {
    const answers = {
      'osuApi.beatmap': ONLINE_BEATMAP,
      'osuApi.leaderboard': {
        ...LEADERBOARD,
        scores: [{ totalScore: 1000, pp: 10, user: { userId: 1, avatarUrl: null } }],
      } as unknown as OsuLeaderboard,
      'osuApi.cachedLeaderboard': null,
    };
    const mods: LeaderboardQuery['mods'] = { ...DEFAULT_MODS_FILTER, mode: 'replay' };
    const sources = await loadWidgetSources(
      input(fakeBridge(answers).bridge, { leaderboard: { order: 'score', size: 100, mods } }),
    );
    // The replay's mods are Classic only: they are not asked for, so the combination is NM.
    expect(sources.leaderboard?.filter).toBe('NM');
    const global = await loadWidgetSources(input(fakeBridge(answers).bridge));
    expect(global.leaderboard?.filter).toBe('');
  });

  it('goes on with nulls while the channels are not there (INTERNAL) or fail', async () => {
    const { bridge } = fakeBridge({ 'pp.play': new Error('gone') });
    const sources = await loadWidgetSources(input(bridge));
    expect(sources).toMatchObject({
      difficulty: null,
      performance: null,
      leaderboard: null,
      player: null,
    });
    expect(sources.bpm).toHaveLength(2);
  });

  it('asks nothing online without the API, nor for Auto or a replay without a name', async () => {
    const offline = fakeBridge({});
    await loadWidgetSources(input(offline.bridge, { online: false }));
    expect(offline.channels().sort()).toEqual(['pp.difficulty', 'pp.play']);
    const auto = fakeBridge({ 'osuApi.beatmap': ONLINE_BEATMAP });
    await loadWidgetSources(input(auto.bridge, { playerName: 'Auto' }));
    expect(auto.channels()).not.toContain('osuApi.user');
    const unnamed = fakeBridge({ 'osuApi.beatmap': ONLINE_BEATMAP });
    await loadWidgetSources(input(unnamed.bridge, { playerName: '' }));
    expect(unnamed.channels()).not.toContain('osuApi.user');
  });

  it('has no leaderboard for a difficulty the website does not rank', async () => {
    const { bridge, channels } = fakeBridge({
      'osuApi.beatmap': { ...ONLINE_BEATMAP, status: 'graveyard' },
      'osuApi.leaderboard': LEADERBOARD,
    });
    const sources = await loadWidgetSources(input(bridge));
    expect(sources.leaderboard).toBeNull();
    expect(channels()).not.toContain('osuApi.leaderboard');
  });

  it('asks nothing about a difficulty without its MD5', async () => {
    const { bridge, channels } = fakeBridge({});
    const sources = await loadWidgetSources(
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
    const sources = await loadWidgetSources(input(bridge));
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
    const given: OnlineParts = {
      beatmap: { ...ONLINE_BEATMAP, beatmapsetId: 7 },
      leaderboard: board(3).scores,
      leaderboardIncomplete: false,
      leaderboardLimits: [],
      player: { ...USER, avatarUrl: picture(7) },
      avatars: [{ userId: 100, sha256: hash(1) }],
    };
    const { bridge, channels } = fakeBridge({});
    const sources = await loadWidgetSources(
      input(bridge, { online: given, leaderboard: query('score') }),
    );
    expect(sources.avatars).toEqual(given.avatars);
    expect(sources.avatars).not.toBe(given.avatars);
    expect(sources.leaderboard).toEqual({
      scores: given.leaderboard,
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
    expect((await loadWidgetSources(input(offline.bridge, { online: false }))).avatars).toEqual([]);
    const none = fakeBridge({ 'osuApi.user': { ...USER, avatarUrl: null } });
    expect((await loadWidgetSources(input(none.bridge))).avatars).toEqual([]);
    expect(none.channels()).not.toContain('osuApi.pictures');
    const failing = fakeBridge({ 'osuApi.user': { ...USER, avatarUrl: picture(7) } });
    expect((await loadWidgetSources(input(failing.bridge))).avatars).toEqual([]);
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
