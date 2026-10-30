/**
 * Loading the information widgets' sources of a play: what is asked of the main process (the
 * pp channels and, with the osu! API, the beatmap, its leaderboard and the player), and that
 * any part that fails or is not there yet (the channels answer INTERNAL before they are built)
 * stays null without stopping the rest.
 */
import { describe, expect, it, vi } from 'vitest';
import {
  createGame,
  createRules,
  defaultLayout,
  framesFromInputs,
  framesWithUpdates,
  generateAutoInputs,
  parseBeatmap,
  processBeatmap,
  recordPlay,
} from '@ord/core';
import type {
  DifficultyPerformance,
  IpcChannel,
  IpcRequest,
  IpcResult,
  OrdBridge,
  OsuBeatmap,
  OsuLeaderboard,
  OsuUser,
  PlayPerformance,
} from '@ord/core';
import {
  applyWidgetFrame,
  leaderboardOrder,
  loadWidgetSources,
} from '../src/playback/widget-sources.ts';
import type { WidgetSourceInput } from '../src/playback/widget-sources.ts';
import type { HudState } from '../src/render/types.ts';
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
const USER = { userId: 7, username: 'Someone' } as OsuUser;

type Answers = Partial<Record<IpcChannel, unknown>>;

/** A bridge answering each channel from `answers`, INTERNAL for the others; it logs the calls. */
function fakeBridge(answers: Answers) {
  const calls: { channel: IpcChannel; request: unknown }[] = [];
  const bridge: Pick<OrdBridge, 'invoke'> = {
    invoke: async <C extends IpcChannel>(channel: C, request: IpcRequest<C>) => {
      calls.push({ channel, request });
      if (channel in answers) {
        const value = answers[channel];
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

/** A circle and a slider, played by Auto under stable's rules with Classic. */
function input(bridge: Pick<OrdBridge, 'invoke'>, extra: Partial<WidgetSourceInput> = {}) {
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
    failTime: null,
    online: true,
  };
  return { ...base, ...extra };
}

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
      failTime: null,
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
    expect(request('osuApi.leaderboard')).toEqual({ beatmapId: 42, mods: [], limit: 50 });
    expect(request('osuApi.user')).toEqual({ username: 'Someone' });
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

  it('ranks the leaderboard as the layout’s leaderboard asks', async () => {
    const answers = {
      'osuApi.beatmap': ONLINE_BEATMAP,
      'osuApi.leaderboard': {
        ...LEADERBOARD,
        scores: [{ totalScore: 1000, pp: 10 }],
      } as unknown as OsuLeaderboard,
    };
    const byScore = await loadWidgetSources(
      input(fakeBridge(answers).bridge, { leaderboardOrder: 'score' }),
    );
    expect(byScore.leaderboard?.order).toBe('score');
    // Without every score's total it cannot rank by score: by pp, with a warning.
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const missing = await loadWidgetSources(
      input(
        fakeBridge({
          ...answers,
          'osuApi.leaderboard': { ...LEADERBOARD, scores: [{ pp: 10 }] },
        }).bridge,
        { leaderboardOrder: 'score' },
      ),
    );
    expect(missing.leaderboard?.order).toBe('pp');
    expect(warn).toHaveBeenCalledOnce();
    warn.mockRestore();
  });

  it('reads the order of the leaderboard the layout shows', () => {
    const layout = defaultLayout();
    expect(leaderboardOrder(layout)).toBe('pp');
    const board = layout.elements.find((element) => element.id === 'leaderboard')!;
    board.options = { ...board.options, order: 'score' };
    expect(leaderboardOrder(layout)).toBe('score');
    // A hidden one is not drawn: by pp.
    board.visible = false;
    expect(leaderboardOrder(layout)).toBe('pp');
    // One of the results only, before or after the gameplay's: the gameplay's comes first.
    const results = { ...board, id: 'results-board', visible: true, scenes: ['results' as const] };
    layout.elements.unshift(results);
    expect(leaderboardOrder(layout)).toBe('score');
    board.visible = true;
    board.options = { ...board.options, order: 'pp' };
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(leaderboardOrder(layout)).toBe('pp');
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

describe('applyWidgetFrame', () => {
  const live = { score: 0, accuracy: 1, combo: 0, maxCombo: 0, health: 1, grade: 'SS' as const };

  it('leaves the widgets empty until the sources are there', () => {
    const hud: Pick<HudState, 'widgets' | 'widgetSources'> = {};
    applyWidgetFrame(undefined, live, 0, hud);
    expect(hud).toEqual({ widgets: null, widgetSources: null });
    applyWidgetFrame({ sources: null }, live, 0, hud);
    expect(hud).toEqual({ widgets: null, widgetSources: null });
  });
});
